import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { documents, documentChunks, memories, type MessageSource } from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  ai,
  chunkText,
  embedTexts,
  cosineSimilarity,
  keywordScore,
} from '../gemini.ts';
import { ALLOWED_DOC_MIMES, sanitizeApiError } from '../security.ts';
import { inspectApkBuffer, isApkZipBuffer } from '../utils/apkInspector.ts';
import { estimateTokenCount, logAudit, recordUsage } from '../../db/queries.ts';
import { enforceRateLimitAndQuota } from '../quotas.ts';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

router.get('/documents', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const rows = await db
      .select({
        id: documents.id,
        collectionName: documents.collectionName,
        title: documents.title,
        filename: documents.filename,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        summary: documents.summary,
        chunkCount: documents.chunkCount,
        status: documents.status,
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(eq(documents.userId, userId))
      .orderBy(desc(documents.createdAt));

    res.json({ documents: rows });
  } catch (error) {
    console.error('List documents failed:', error);
    res.status(500).json({ error: 'Could not load documents.' });
  }
});

router.post(
  '/documents',
  enforceRateLimitAndQuota({ feature: 'rag_upload' }),
  (req, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'This file is too large. Maximum upload size is 25 MB.' });
          return;
        }
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Could not read uploaded file.',
        });
        return;
      }
      next();
    });
  },
  async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const collectionName =
      typeof req.body?.collectionName === 'string' && req.body.collectionName.trim()
        ? req.body.collectionName.trim().slice(0, 80)
        : 'Default';

    let title = '';
    let filename = '';
    let mimeType = 'text/plain';
    let sizeBytes = 0;
    let extractedText = '';

    if (req.file) {
      filename = req.file.originalname.slice(0, 140);
      const isApkFile =
        req.file.mimetype === 'application/vnd.android.package-archive' ||
        /\.apk$/i.test(filename);
      mimeType = isApkFile ? 'application/vnd.android.package-archive' : req.file.mimetype;
      if (!isApkFile && !ALLOWED_DOC_MIMES.has(mimeType)) {
        res.status(400).json({ error: `Unsupported file type (${mimeType}).` });
        return;
      }
      title = (typeof req.body?.title === 'string' && req.body.title.trim()) || filename;
      sizeBytes = req.file.size;

      if (isApkFile) {
        if (!isApkZipBuffer(req.file.buffer)) {
          res.status(400).json({ error: 'Invalid APK file. Please select a valid Android .apk package.' });
          return;
        }
        try {
          extractedText = inspectApkBuffer(req.file.buffer, filename);
        } catch (apkErr) {
          res.status(400).json({
            error: apkErr instanceof Error ? apkErr.message : 'Could not inspect this APK file.',
          });
          return;
        }
      } else if (
        mimeType === 'text/plain' ||
        mimeType === 'text/markdown' ||
        mimeType === 'text/csv' ||
        mimeType === 'application/json'
      ) {
        extractedText = req.file.buffer.toString('utf-8');
      } else if (mimeType === 'application/pdf' || mimeType.startsWith('image/')) {
        const base64Data = req.file.buffer.toString('base64');
        const ocrRes = await ai.interactions.create({
          model: 'gemini-helium',
          input: [
            {
              type: mimeType === 'application/pdf' ? 'document' : 'image',
              mime_type: mimeType,
              data: base64Data,
            },
            {
              type: 'text',
              text: 'Extract all readable text faithfully, preserving headings, lists, and tables as plain text/Markdown. Do not add commentary.',
            },
          ],
          store: false,
        });
        extractedText = ocrRes.output_text ?? '';
      } else {
        // Fallback best-effort text read for office XML files
        extractedText = req.file.buffer
          .toString('utf-8')
          .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
          .replace(/\s{3,}/g, '\n')
          .trim();
        if (extractedText.length < 40) {
          res.status(400).json({
            error: 'For DOCX/XLSX/PPTX files, please export as PDF/CSV/TXT or paste the content directly for accurate extraction.',
          });
          return;
        }
      }
    } else {
      const schema = z.object({
        title: z.string().min(1).max(160),
        content: z.string().min(10).max(200000),
        collectionName: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide a document file or at least 10 characters of text content.' });
        return;
      }
      title = parsed.data.title;
      filename = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}.txt`;
      extractedText = parsed.data.content;
      sizeBytes = Buffer.byteLength(extractedText, 'utf-8');
    }

    if (!extractedText.trim()) {
      res.status(400).json({ error: 'No readable text could be extracted from this document.' });
      return;
    }

    // Generate concise summary
    const summaryRes = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: `Write a crisp 2-3 sentence executive summary of this document:\n\n${extractedText.slice(0, 14000)}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const summary = (summaryRes.output_text ?? '').trim() || 'Document indexed successfully.';

    // Chunk and generate embeddings via gemini-embedding-2
    const chunks = chunkText(extractedText).slice(0, 60);
    let vectors: number[][] = [];
    try {
      vectors = await embedTexts(chunks.map((c) => c.content));
    } catch (embErr) {
      console.error('Embedding generation fallback to keyword-only:', embErr);
      vectors = chunks.map(() => []);
    }

    const [createdDoc] = await db
      .insert(documents)
      .values({
        userId,
        collectionName,
        title,
        filename,
        mimeType,
        sizeBytes,
        extractedText: extractedText.slice(0, 200000),
        summary,
        chunkCount: chunks.length,
        status: 'ready',
      })
      .returning();

    if (chunks.length > 0) {
      await db.insert(documentChunks).values(
        chunks.map((c, idx) => ({
          documentId: createdDoc.id,
          userId,
          chunkIndex: idx,
          pageRef: c.pageRef,
          content: c.content,
          embedding: vectors[idx] ?? [],
        })),
      );
    }

    await recordUsage(
      userId,
      'gemini-embedding-2',
      'rag',
      estimateTokenCount(extractedText.slice(0, 30000)),
      0,
      'gemini',
      req.resolvedWorkspaceId ?? null,
    );
    await logAudit(userId, 'document.upload', 'documents', String(createdDoc.id), {
      title,
      chunkCount: chunks.length,
    });

    res.status(201).json({
      document: {
        id: createdDoc.id,
        collectionName: createdDoc.collectionName,
        title: createdDoc.title,
        filename: createdDoc.filename,
        mimeType: createdDoc.mimeType,
        sizeBytes: createdDoc.sizeBytes,
        summary: createdDoc.summary,
        chunkCount: createdDoc.chunkCount,
        status: createdDoc.status,
        createdAt: createdDoc.createdAt,
      },
    });
  } catch (error) {
    console.error('Document upload failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.delete('/documents/:id', async (req: AuthRequest, res) => {
  try {
    const docId = Number(req.params.id);
    const userId = req.dbUser!.id;
    const deleted = await db
      .delete(documents)
      .where(and(eq(documents.id, docId), eq(documents.userId, userId)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    await logAudit(userId, 'document.delete', 'documents', String(docId));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete document failed:', error);
    res.status(500).json({ error: 'Could not delete document.' });
  }
});

const ragQuerySchema = z.object({
  query: z.string().min(2).max(4000),
  documentIds: z.array(z.number().int().positive()).max(20).optional(),
  compareMode: z.boolean().optional(),
});

router.post('/rag/query', enforceRateLimitAndQuota({ feature: 'rag_query' }), async (req: AuthRequest, res) => {
  try {
    const parsed = ragQuerySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid question.' });
      return;
    }
    const userId = req.dbUser!.id;
    const { query, documentIds, compareMode } = parsed.data;

    const whereClause =
      documentIds && documentIds.length > 0
        ? and(eq(documentChunks.userId, userId), inArray(documentChunks.documentId, documentIds))
        : eq(documentChunks.userId, userId);

    const rows = await db
      .select({
        id: documentChunks.id,
        documentId: documentChunks.documentId,
        chunkIndex: documentChunks.chunkIndex,
        pageRef: documentChunks.pageRef,
        content: documentChunks.content,
        embedding: documentChunks.embedding,
        docTitle: documents.title,
      })
      .from(documentChunks)
      .innerJoin(documents, eq(documentChunks.documentId, documents.id))
      .where(whereClause)
      .limit(200);

    if (rows.length === 0) {
      res.status(400).json({ error: 'Upload at least one document before querying.' });
      return;
    }

    let queryVector: number[] = [];
    try {
      const [vec] = await embedTexts([query]);
      queryVector = vec ?? [];
    } catch {
      queryVector = [];
    }

    const ranked = rows
      .map((r) => {
        const semantic =
          queryVector.length && Array.isArray(r.embedding) && r.embedding.length
            ? cosineSimilarity(queryVector, r.embedding)
            : 0;
        const kw = keywordScore(query, r.content);
        const score = semantic * 0.72 + kw * 0.28;
        return { ...r, semantic, kw, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, compareMode ? 10 : 7);

    const passages = ranked
      .map(
        (r, i) =>
          `[Source ${i + 1} | ${r.docTitle} | ${r.pageRef} | Score: ${(r.score * 100).toFixed(0)}%]\n${r.content}`,
      )
      .join('\n\n---\n\n');

    const instruction = compareMode
      ? 'Compare and contrast the provided document sources thoroughly. Highlight agreements, differences, missing clauses, and cite every claim with [Source X].'
      : 'Answer the question strictly using the retrieved document passages below. Cite claims inline using [Source X] with document title and page reference. If information is missing from the passages, state that clearly.';

    const response = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Question: ${query}\n\nRetrieved passages:\n\n${passages}`,
      system_instruction: instruction,
      generation_config: { thinking_level: 'high' },
      store: false,
    });

    const answer = response.output_text ?? 'No answer could be generated.';
    const sources: MessageSource[] = ranked.map((r) => ({
      url: `#doc-${r.documentId}`,
      title: `${r.docTitle} (${r.pageRef})`,
      snippet: r.content.slice(0, 220),
      documentId: r.documentId,
      pageRef: r.pageRef,
    }));

    await recordUsage(
      userId,
      'gemini-helium',
      'rag',
      estimateTokenCount(query + passages),
      estimateTokenCount(answer),
      'gemini',
      req.resolvedWorkspaceId ?? null,
    );

    res.json({
      answer,
      sources,
      matches: ranked.map((r) => ({
        documentId: r.documentId,
        docTitle: r.docTitle,
        pageRef: r.pageRef,
        score: Number(r.score.toFixed(3)),
        excerpt: r.content.slice(0, 260),
      })),
    });
  } catch (error) {
    console.error('RAG query failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

// ---- AI Memory CRUD ----

router.get('/memories', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const rows = await db
      .select()
      .from(memories)
      .where(eq(memories.userId, userId))
      .orderBy(desc(memories.updatedAt));
    res.json({ memories: rows, memoryEnabled: req.dbUser!.memoryEnabled });
  } catch (error) {
    console.error('List memories failed:', error);
    res.status(500).json({ error: 'Could not load memories.' });
  }
});

router.post('/memories', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      category: z.enum(['preference', 'fact', 'project', 'context']).default('preference'),
      content: z.string().min(3).max(600),
      expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid memory content (3–600 characters).' });
      return;
    }
    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const [created] = await db
      .insert(memories)
      .values({
        userId: req.dbUser!.id,
        category: parsed.data.category,
        content: parsed.data.content.trim(),
        expiresAt,
        active: true,
      })
      .returning();

    res.status(201).json({ memory: created });
  } catch (error) {
    console.error('Create memory failed:', error);
    res.status(500).json({ error: 'Could not save memory.' });
  }
});

router.patch('/memories/:id', async (req: AuthRequest, res) => {
  try {
    const memId = Number(req.params.id);
    const schema = z.object({
      content: z.string().min(3).max(600).optional(),
      category: z.enum(['preference', 'fact', 'project', 'context']).optional(),
      active: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid memory update.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.content !== undefined) updates.content = parsed.data.content.trim();
    if (parsed.data.category !== undefined) updates.category = parsed.data.category;
    if (parsed.data.active !== undefined) updates.active = parsed.data.active;

    const [updated] = await db
      .update(memories)
      .set(updates)
      .where(and(eq(memories.id, memId), eq(memories.userId, req.dbUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ memory: updated });
  } catch (error) {
    console.error('Update memory failed:', error);
    res.status(500).json({ error: 'Could not update memory.' });
  }
});

router.delete('/memories/:id', async (req: AuthRequest, res) => {
  try {
    const memId = Number(req.params.id);
    const deleted = await db
      .delete(memories)
      .where(and(eq(memories.id, memId), eq(memories.userId, req.dbUser!.id)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete memory failed:', error);
    res.status(500).json({ error: 'Could not delete memory.' });
  }
});

export default router;
