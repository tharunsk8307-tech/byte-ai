import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import { and, desc, eq, asc, ilike, or, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  conversations,
  messages,
  memories,
  projects,
  documentChunks,
  documents,
  type MessageSource,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  ai,
  normalizeTextModel,
  normalizeThinkingLevel,
  extractSourcesFromSteps,
  extractThoughtSummaryFromSteps,
  embedTexts,
  cosineSimilarity,
  keywordScore,
} from '../gemini.ts';
import { isCohereModel, streamCohereChat, type CohereChatMessage } from '../cohere.ts';
import {
  isOpenRouterModel,
  streamOpenRouterChat,
  type OpenRouterChatMessage,
} from '../openrouter.ts';
import { isGroqModel, streamGroqChat, type GroqChatMessage } from '../groq.ts';
import {
  isOllamaCloudModel,
  streamOllamaCloudChat,
  type OllamaChatMessage,
} from '../ollama.ts';
import { estimateTokenCount, logAudit, recordUsage } from '../../db/queries.ts';
import { sanitizeApiError } from '../security.ts';
import { enforceRateLimitAndQuota } from '../quotas.ts';
import { RequestTimer } from '../timing.ts';

const router = Router();
router.use(requireAuth);

// Adaptive fast-path: if Gemini Helium stalls beyond 2.5s, route straight to
// fast Gemini 3.5 Flash Lite for 5 minutes before probing Helium again.
const HELIUM_FAST_TIMEOUT_MS = 2_500;
const HELIUM_COOLDOWN_MS = 5 * 60_000;
let heliumSlowUntil = 0;

const createConvSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  folder: z.string().min(1).max(60).optional(),
  projectId: z.number().int().positive().nullable().optional(),
  workspaceId: z.number().int().positive().nullable().optional(),
  model: z.string().optional(),
  thinkingLevel: z.string().optional(),
});

const updateConvSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  folder: z.string().min(1).max(60).optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  model: z.string().optional(),
  thinkingLevel: z.string().optional(),
  projectId: z.number().int().positive().nullable().optional(),
});

router.get('/conversations', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const includeArchived = req.query.archived === 'true';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const whereClause = q
      ? and(
          eq(conversations.userId, userId),
          or(
            ilike(conversations.title, `%${q}%`),
            ilike(conversations.folder, `%${q}%`),
          ),
        )
      : includeArchived
        ? eq(conversations.userId, userId)
        : and(eq(conversations.userId, userId), eq(conversations.archived, false));

    const rows = await db
      .select()
      .from(conversations)
      .where(whereClause)
      .orderBy(desc(conversations.pinned), desc(conversations.updatedAt))
      .limit(100);

    res.json({ conversations: rows });
  } catch (error) {
    console.error('List conversations failed:', error);
    res.status(500).json({ error: 'Could not load conversations.' });
  }
});

router.get('/conversations/search', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ conversations: [], matchedMessages: [] });
      return;
    }

    const convRows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.userId, userId), ilike(conversations.title, `%${q}%`)))
      .orderBy(desc(conversations.updatedAt))
      .limit(25);

    const msgRows = await db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        role: messages.role,
        content: messages.content,
        createdAt: messages.createdAt,
        conversationTitle: conversations.title,
      })
      .from(messages)
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .where(and(eq(messages.userId, userId), ilike(messages.content, `%${q}%`)))
      .orderBy(desc(messages.createdAt))
      .limit(30);

    res.json({ conversations: convRows, matchedMessages: msgRows });
  } catch (error) {
    console.error('Search conversations failed:', error);
    res.status(500).json({ error: 'Search failed.' });
  }
});

router.post('/conversations', async (req: AuthRequest, res) => {
  try {
    const parsed = createConvSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid conversation parameters.' });
      return;
    }
    const userId = req.dbUser!.id;
    const model = normalizeTextModel(parsed.data.model ?? req.dbUser!.defaultModel);
    const thinkingLevel = normalizeThinkingLevel(
      parsed.data.thinkingLevel ?? req.dbUser!.defaultThinkingLevel,
      model,
    );

    const [created] = await db
      .insert(conversations)
      .values({
        userId,
        title: parsed.data.title ?? 'New Conversation',
        folder: parsed.data.folder ?? 'General',
        projectId: parsed.data.projectId ?? null,
        workspaceId: parsed.data.workspaceId ?? null,
        model,
        thinkingLevel,
      })
      .returning();

    res.status(201).json({ conversation: created });
  } catch (error) {
    console.error('Create conversation failed:', error);
    res.status(500).json({ error: 'Could not create conversation.' });
  }
});

router.get('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const userId = req.dbUser!.id;
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
      .limit(1);

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const msgRows = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(asc(messages.createdAt), asc(messages.id));

    res.json({ conversation: conv, messages: msgRows });
  } catch (error) {
    console.error('Get conversation failed:', error);
    res.status(500).json({ error: 'Could not load conversation.' });
  }
});

router.patch('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const parsed = updateConvSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update data.' });
      return;
    }
    const userId = req.dbUser!.id;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.title !== undefined) updates.title = parsed.data.title;
    if (parsed.data.folder !== undefined) updates.folder = parsed.data.folder;
    if (parsed.data.pinned !== undefined) updates.pinned = parsed.data.pinned;
    if (parsed.data.archived !== undefined) updates.archived = parsed.data.archived;
    if (parsed.data.projectId !== undefined) updates.projectId = parsed.data.projectId;
    if (parsed.data.model !== undefined) updates.model = normalizeTextModel(parsed.data.model);
    if (parsed.data.thinkingLevel !== undefined) {
      updates.thinkingLevel = normalizeThinkingLevel(
        parsed.data.thinkingLevel,
        (updates.model as string) ?? 'gemini-helium',
      );
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  } catch (error) {
    console.error('Update conversation failed:', error);
    res.status(500).json({ error: 'Could not update conversation.' });
  }
});

router.delete('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const userId = req.dbUser!.id;
    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
      .returning();

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    await logAudit(userId, 'conversation.delete', 'conversations', String(convId));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete conversation failed:', error);
    res.status(500).json({ error: 'Could not delete conversation.' });
  }
});

router.post('/conversations/:id/branch', async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const upToMessageId = Number(req.body?.upToMessageId ?? 0);
    const userId = req.dbUser!.id;

    const [original] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
      .limit(1);

    if (!original) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const origMsgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, convId))
      .orderBy(asc(messages.createdAt), asc(messages.id));

    const sliceMsgs =
      upToMessageId > 0
        ? origMsgs.filter((m) => m.id <= upToMessageId)
        : origMsgs;

    const [branched] = await db
      .insert(conversations)
      .values({
        userId,
        title: `${original.title} (Branch)`.slice(0, 160),
        folder: original.folder,
        projectId: original.projectId,
        model: original.model,
        thinkingLevel: original.thinkingLevel,
        branchFromId: original.id,
      })
      .returning();

    if (sliceMsgs.length > 0) {
      await db.insert(messages).values(
        sliceMsgs.map((m) => ({
          conversationId: branched.id,
          userId,
          role: m.role,
          content: m.content,
          thoughtSummary: m.thoughtSummary,
          model: m.model,
          inputTokens: m.inputTokens,
          outputTokens: m.outputTokens,
          sources: m.sources,
        })),
      );
    }

    res.status(201).json({ conversation: branched });
  } catch (error) {
    console.error('Branch conversation failed:', error);
    res.status(500).json({ error: 'Could not branch conversation.' });
  }
});

router.post('/conversations/:id/share', async (req: AuthRequest, res) => {
  try {
    const convId = Number(req.params.id);
    const userId = req.dbUser!.id;
    const enable = req.body?.shared !== false;
    const token = enable ? crypto.randomBytes(16).toString('hex') : null;

    const [updated] = await db
      .update(conversations)
      .set({ shared: enable, shareToken: token, updatedAt: new Date() })
      .where(and(eq(conversations.id, convId), eq(conversations.userId, userId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  } catch (error) {
    console.error('Share conversation failed:', error);
    res.status(500).json({ error: 'Could not update share permissions.' });
  }
});

router.patch('/messages/:id/feedback', async (req: AuthRequest, res) => {
  try {
    const msgId = Number(req.params.id);
    const userId = req.dbUser!.id;
    const feedback = req.body?.feedback === 'up' || req.body?.feedback === 'down' ? req.body.feedback : null;

    const [updated] = await db
      .update(messages)
      .set({ feedback })
      .where(and(eq(messages.id, msgId), eq(messages.userId, userId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ message: updated });
  } catch (error) {
    console.error('Feedback update failed:', error);
    res.status(500).json({ error: 'Could not save feedback.' });
  }
});

const chatImageSchema = z.object({
  name: z.string().min(1).max(120),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  data: z.string().min(16).max(4_000_000),
});

const streamChatSchema = z.object({
  conversationId: z.number().int().positive(),
  prompt: z.string().max(30000).default(''),
  model: z.string().optional(),
  thinkingLevel: z.string().optional(),
  useWebSearch: z.boolean().optional(),
  useMemory: z.boolean().optional(),
  documentIds: z.array(z.number().int().positive()).max(10).optional(),
  images: z.array(chatImageSchema).max(4).optional(),
  regenerateFromMessageId: z.number().int().positive().optional(),
  editMessageId: z.number().int().positive().optional(),
  ephemeral: z.boolean().optional(),
});

router.post('/chat/stream', enforceRateLimitAndQuota({ feature: 'chat' }), async (req: AuthRequest, res) => {
  const parsed = streamChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat request payload.' });
    return;
  }

  const userId = req.dbUser!.id;
  const {
    conversationId,
    prompt: rawPrompt,
    useWebSearch,
    useMemory,
    documentIds,
    images = [],
    regenerateFromMessageId,
    editMessageId,
    ephemeral = false,
  } = parsed.data;
  const prompt = rawPrompt.trim();
  const hasImages = images.length > 0;
  if (!prompt && !hasImages) {
    res.status(400).json({ error: 'Please enter a message or attach an image.' });
    return;
  }
  const effectivePrompt = prompt || (images.length === 1 ? 'Analyze this image.' : 'Analyze these images.');

  const timer = new RequestTimer('chat/stream');
  const dbStart = performance.now();

  try {
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
      .limit(1);

    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const model = normalizeTextModel(parsed.data.model ?? conv.model);
    const thinkingLevel = normalizeThinkingLevel(
      parsed.data.thinkingLevel ?? conv.thinkingLevel,
      model,
    );

    // Handle regenerate or edit by removing subsequent messages
    const truncateFromId = ephemeral ? undefined : editMessageId ?? regenerateFromMessageId;
    if (truncateFromId) {
      const allMsgs = await db
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt), asc(messages.id));
      const toDelete = allMsgs.filter((m) => m.id >= truncateFromId).map((m) => m.id);
      if (toDelete.length > 0) {
        await db.delete(messages).where(inArray(messages.id, toDelete));
      }
    }

    // Parallelize independent context queries before calling the AI model
    const allowMemory = useMemory !== false && req.dbUser!.memoryEnabled;
    const hasDocs = Boolean(documentIds && documentIds.length > 0);

    const [historyRows, projectRows, memRows, chunkRows] = await Promise.all([
      db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt), asc(messages.id))
        .limit(24),
      conv.projectId
        ? db
            .select()
            .from(projects)
            .where(and(eq(projects.id, conv.projectId), eq(projects.userId, userId)))
            .limit(1)
        : Promise.resolve([]),
      allowMemory
        ? db
            .select()
            .from(memories)
            .where(and(eq(memories.userId, userId), eq(memories.active, true)))
            .orderBy(desc(memories.updatedAt))
            .limit(12)
        : Promise.resolve([]),
      hasDocs
        ? db
            .select({
              content: documentChunks.content,
              pageRef: documentChunks.pageRef,
              embedding: documentChunks.embedding,
              documentId: documentChunks.documentId,
              docTitle: documents.title,
            })
            .from(documentChunks)
            .innerJoin(documents, eq(documentChunks.documentId, documents.id))
            .where(and(eq(documentChunks.userId, userId), inArray(documentChunks.documentId, documentIds!)))
            .limit(120)
        : Promise.resolve([]),
    ]);

    const shouldRetitle =
      conv.title === 'New Conversation' && historyRows.length === 0;
    const autoTitle = shouldRetitle
      ? effectivePrompt.replace(/\s+/g, ' ').trim().slice(0, 58) || 'New Conversation'
      : conv.title;

    const userImageSources: MessageSource[] = hasImages
      ? images.map((img, idx) => ({
          url: `#img-${idx + 1}`,
          title: img.name,
          snippet:
            img.data.length <= 600_000 ? `data:${img.mimeType};base64,${img.data}` : undefined,
        }))
      : [];

    // Run user message insert and conversation metadata update in parallel (skipped for ephemeral compare streams)
    const [insertedUser] = ephemeral
      ? [[]]
      : await Promise.all([
          !regenerateFromMessageId
            ? db
                .insert(messages)
                .values({
                  conversationId,
                  userId,
                  role: 'user',
                  content:
                    prompt ||
                    (images.length === 1 ? 'Analyze this image.' : `Analyze ${images.length} images.`),
                  model,
                  inputTokens: estimateTokenCount(effectivePrompt) + images.length * 260,
                  sources: userImageSources,
                })
                .returning()
            : Promise.resolve([]),
          db
            .update(conversations)
            .set({
              title: autoTitle,
              model,
              thinkingLevel,
              updatedAt: new Date(),
            })
            .where(eq(conversations.id, conversationId)),
        ]);
    const savedUserMessageId = insertedUser[0]?.id ?? null;
    timer.record('db', performance.now() - dbStart);

    // Build system instruction with optional Project, Memory, and RAG context
    const systemParts: string[] = [
      'You are ByteAI, an enterprise AI assistant. Give accurate, clear, well-structured answers using clean Markdown.',
    ];

    const proj = projectRows[0];
    if (proj?.systemPrompt?.trim()) {
      systemParts.push(`Project instructions (${proj.name}):\n${proj.systemPrompt.trim()}`);
    }

    if (memRows.length > 0) {
      const memLines = memRows.map((m) => `- [${m.category}] ${m.content}`).join('\n');
      systemParts.push(`User-approved preferences and context:\n${memLines}`);
    }

    const ragSources: MessageSource[] = [];
    if (chunkRows.length > 0) {
      await timer.time('rag_search', async () => {
        let qVec: number[] = [];
        try {
          const [vec] = await embedTexts([prompt]);
          qVec = vec ?? [];
        } catch {
          qVec = [];
        }
        const scored = chunkRows
          .map((c) => {
            const sem = qVec.length && Array.isArray(c.embedding) && c.embedding.length
              ? cosineSimilarity(qVec, c.embedding)
              : 0;
            const kw = keywordScore(prompt, c.content);
            return { ...c, score: sem * 0.72 + kw * 0.28 };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 6);

        if (scored.length > 0) {
          const contextStr = scored
            .map((s, i) => `[Doc ${i + 1}: ${s.docTitle}, ${s.pageRef}]\n${s.content}`)
            .join('\n\n');
          systemParts.push(
            `Retrieved document passages (cite document title and page when using these):\n\n${contextStr}`,
          );
          for (const s of scored) {
            ragSources.push({
              url: `#doc-${s.documentId}`,
              title: `${s.docTitle} (${s.pageRef})`,
              snippet: s.content.slice(0, 180),
              documentId: s.documentId,
              pageRef: s.pageRef,
            });
          }
        }
      });
    }

    // Build stateless multi-turn input array (with optional inline image blocks)
    type GeminiContentBlock =
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string };

    const inputHistory: Array<{
      type: 'user_input' | 'model_output';
      content: GeminiContentBlock[];
    }> = [];

    for (const h of historyRows) {
      if (h.role === 'user') {
        inputHistory.push({ type: 'user_input', content: [{ type: 'text', text: h.content }] });
      } else if (h.role === 'assistant') {
        inputHistory.push({ type: 'model_output', content: [{ type: 'text', text: h.content }] });
      }
    }

    const latestUserContent: GeminiContentBlock[] = [{ type: 'text', text: effectivePrompt }];
    if (hasImages) {
      for (const img of images) {
        latestUserContent.push({
          type: 'image',
          mime_type: img.mimeType,
          data: img.data,
        });
      }
    }
    inputHistory.push({ type: 'user_input', content: latestUserContent });

    // Prepare SSE headers (disable proxy buffering so chunks stream immediately)
    timer.applyHeader(res);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keep-alive\n\n');
      }
    }, 10_000);

    sendEvent('meta', {
      conversationId,
      title: autoTitle,
      userMessageId: savedUserMessageId,
      model,
      thinkingLevel,
      ragSources,
    });

    const controller = new AbortController();
    res.on('close', () => {
      clearInterval(heartbeat);
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const useCohere = !hasImages && isCohereModel(model);
    const useOpenRouter = !hasImages && isOpenRouterModel(model);
    const useGroq = !hasImages && isGroqModel(model);
    const useOllamaCloud = !hasImages && isOllamaCloudModel(model);
    const reroutedForVision =
      hasImages &&
      (isCohereModel(model) || isOpenRouterModel(model) || isGroqModel(model) || isOllamaCloudModel(model));
    let effectiveModel = reroutedForVision ? 'gemini-3.5-flash-lite' : model;
    let effectiveProvider: 'cohere' | 'openrouter' | 'groq' | 'ollama-cloud' | 'gemini' = useCohere
      ? 'cohere'
      : useOpenRouter
        ? 'openrouter'
        : useGroq
          ? 'groq'
          : useOllamaCloud
            ? 'ollama-cloud'
            : 'gemini';
    let fullText = '';
    let thoughtText = '';
    const webSources: MessageSource[] = [];
    const seenUrls = new Set<string>();
    let realInputTokens: number | null = null;
    let realOutputTokens: number | null = null;
    const aiStart = performance.now();
    let firstTokenRecorded = false;
    const markFirstToken = () => {
      if (!firstTokenRecorded) {
        firstTokenRecorded = true;
        timer.record('ai_ttft', performance.now() - aiStart);
      }
    };

    const runGeminiStream = async (
      targetModel: string,
      allowSearch: boolean,
      forcedThinking?: 'high' | 'medium' | 'low' | 'minimal',
      firstTokenTimeoutMs = 0,
    ) => {
      const tools = allowSearch ? [{ type: 'google_search' as const }] : undefined;
      const targetThinking =
        forcedThinking ??
        normalizeThinkingLevel(parsed.data.thinkingLevel ?? conv.thinkingLevel, targetModel);

      let timedOut = false;
      let firstChunkTimer: ReturnType<typeof setTimeout> | null = null;
      let timeoutReject: ((err: Error) => void) | null = null;
      const timeoutPromise =
        firstTokenTimeoutMs > 0
          ? new Promise<never>((_resolve, reject) => {
              timeoutReject = reject;
              firstChunkTimer = setTimeout(() => {
                timedOut = true;
                reject(new Error(`MODEL_TIMEOUT_${targetModel}`));
              }, firstTokenTimeoutMs);
            })
          : null;

      const clearFirstTimer = () => {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = null;
        }
      };

      const executeStream = async () => {
        let stream;
        try {
          stream = await ai.interactions.create({
            model: targetModel,
            input: inputHistory,
            system_instruction: systemParts.join('\n\n'),
            generation_config: { thinking_level: targetThinking },
            tools,
            stream: true,
            store: false,
          });
        } catch (streamErr) {
          const msg = streamErr instanceof Error ? streamErr.message : String(streamErr);
          if (allowSearch && (msg.includes('429') || msg.toLowerCase().includes('quota'))) {
            throw new Error(
              'Live Web Search grounding requires a billing-enabled API key quota. Turn off Web Search to continue chatting with this model.',
            );
          }
          throw streamErr;
        }

        for await (const event of stream) {
          if (controller.signal.aborted || timedOut) break;
          const ev = event as {
            event_type?: string;
            delta?: {
              type?: string;
              text?: string;
              summary?: Array<{ type?: string; text?: string }>;
              annotations?: Array<{ type?: string; url?: string; title?: string }>;
            };
            interaction?: { steps?: unknown[] };
          };

          if (ev.event_type === 'step.delta' && ev.delta) {
            if (ev.delta.type === 'text' && ev.delta.text) {
              clearFirstTimer();
              markFirstToken();
              fullText += ev.delta.text;
              sendEvent('delta', { text: ev.delta.text });
            } else if (ev.delta.type === 'thought_summary' && Array.isArray(ev.delta.summary)) {
              const chunk = ev.delta.summary
                .filter((s) => s.type === 'text' && typeof s.text === 'string')
                .map((s) => s.text as string)
                .join('');
              if (chunk) {
                thoughtText += chunk;
                sendEvent('thought', { text: chunk });
              }
            }
            if (Array.isArray(ev.delta.annotations)) {
              for (const ann of ev.delta.annotations) {
                if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                  seenUrls.add(ann.url);
                  webSources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          } else if (ev.event_type === 'interaction.completed' && ev.interaction?.steps) {
            const extracted = extractSourcesFromSteps(ev.interaction.steps);
            for (const s of extracted) {
              if (!seenUrls.has(s.url)) {
                seenUrls.add(s.url);
                webSources.push(s);
              }
            }
            if (!thoughtText) {
              thoughtText = extractThoughtSummaryFromSteps(ev.interaction.steps);
            }
          }
        }
        clearFirstTimer();
      };

      try {
        if (timeoutPromise) {
          await Promise.race([executeStream(), timeoutPromise]);
        } else {
          await executeStream();
        }
      } catch (err) {
        clearFirstTimer();
        // Silence unused lint if needed
        void timeoutReject;
        throw err;
      }
    };

    try {
      if (useCohere) {
        const cohereMessages: CohereChatMessage[] = [
          { role: 'system', content: systemParts.join('\n\n') },
        ];
        for (const h of historyRows) {
          if (h.role === 'user') {
            cohereMessages.push({ role: 'user', content: h.content });
          } else if (h.role === 'assistant') {
            cohereMessages.push({ role: 'assistant', content: h.content });
          }
        }
        cohereMessages.push({ role: 'user', content: prompt });

        const result = await streamCohereChat({
          model,
          messages: cohereMessages,
          signal: controller.signal,
          onDelta: (text) => {
            markFirstToken();
            sendEvent('delta', { text });
          },
        });
        fullText = result.fullText;
        realInputTokens = result.inputTokens;
        realOutputTokens = result.outputTokens;
      } else if (useOpenRouter) {
        const openrouterMessages: OpenRouterChatMessage[] = [
          { role: 'system', content: systemParts.join('\n\n') },
        ];
        for (const h of historyRows) {
          if (h.role === 'user') {
            openrouterMessages.push({ role: 'user', content: h.content });
          } else if (h.role === 'assistant') {
            openrouterMessages.push({ role: 'assistant', content: h.content });
          }
        }
        openrouterMessages.push({ role: 'user', content: prompt });

        const result = await streamOpenRouterChat({
          model,
          messages: openrouterMessages,
          signal: controller.signal,
          onDelta: (text) => {
            markFirstToken();
            sendEvent('delta', { text });
          },
        });
        fullText = result.fullText;
        realInputTokens = result.promptTokens;
        realOutputTokens = result.completionTokens;
      } else if (useGroq) {
        const groqMessages: GroqChatMessage[] = [
          { role: 'system', content: systemParts.join('\n\n') },
        ];
        for (const h of historyRows) {
          if (h.role === 'user') {
            groqMessages.push({ role: 'user', content: h.content });
          } else if (h.role === 'assistant') {
            groqMessages.push({ role: 'assistant', content: h.content });
          }
        }
        groqMessages.push({ role: 'user', content: prompt });

        const result = await streamGroqChat({
          model,
          messages: groqMessages,
          signal: controller.signal,
          onDelta: (text) => {
            markFirstToken();
            sendEvent('delta', { text });
          },
        });
        fullText = result.fullText;
        realInputTokens = result.promptTokens;
        realOutputTokens = result.completionTokens;
      } else if (useOllamaCloud) {
        const ollamaMessages: OllamaChatMessage[] = [
          { role: 'system', content: systemParts.join('\n\n') },
        ];
        for (const h of historyRows) {
          if (h.role === 'user') {
            ollamaMessages.push({ role: 'user', content: h.content });
          } else if (h.role === 'assistant') {
            ollamaMessages.push({ role: 'assistant', content: h.content });
          }
        }
        ollamaMessages.push({ role: 'user', content: prompt });

        const result = await streamOllamaCloudChat({
          model,
          messages: ollamaMessages,
          signal: controller.signal,
          onDelta: (text) => {
            markFirstToken();
            sendEvent('delta', { text });
          },
        });
        fullText = result.fullText;
        realInputTokens = result.promptTokens;
        realOutputTokens = result.completionTokens;
      } else {
        if (reroutedForVision) {
          sendEvent('fallback', {
            fromModel: model,
            toModel: effectiveModel,
            reason: 'Switched to Gemini 3.5 Flash Lite to analyze your attached image(s).',
          });
          await runGeminiStream('gemini-3.5-flash-lite', Boolean(useWebSearch), 'minimal', 30_000);
        } else if (model === 'gemini-helium' && !useWebSearch && !hasImages && Date.now() < heliumSlowUntil) {
          effectiveModel = 'gemini-3.5-flash-lite';
          effectiveProvider = 'gemini';
          sendEvent('fallback', {
            fromModel: model,
            toModel: effectiveModel,
            reason: 'Using Gemini 3.5 Flash Lite for instant responses while Gemini Helium is slow.',
          });
          await runGeminiStream('gemini-3.5-flash-lite', false, 'minimal', 20_000);
        } else {
          try {
            if (model === 'gemini-helium' && !useWebSearch && !hasImages) {
              await runGeminiStream('gemini-helium', false, undefined, HELIUM_FAST_TIMEOUT_MS);
              heliumSlowUntil = 0;
            } else {
              await runGeminiStream(model, Boolean(useWebSearch), undefined, 30_000);
            }
          } catch (geminiErr) {
            const gMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
            const shouldFallback =
              model === 'gemini-helium' &&
              !fullText &&
              !controller.signal.aborted &&
              (gMsg.startsWith('MODEL_TIMEOUT_') ||
                gMsg.includes('503') ||
                gMsg.toLowerCase().includes('deadline'));
            if (!shouldFallback) {
              throw geminiErr;
            }
            heliumSlowUntil = Date.now() + HELIUM_COOLDOWN_MS;
            effectiveModel = 'gemini-3.5-flash-lite';
            effectiveProvider = 'gemini';
            sendEvent('fallback', {
              fromModel: model,
              toModel: effectiveModel,
              reason: 'Gemini Helium was slow to respond, so ByteAI switched to Gemini 3.5 Flash Lite for a faster answer.',
            });
            await runGeminiStream('gemini-3.5-flash-lite', false, 'minimal', 20_000);
          }
        }

        // If Gemini completed cleanly with empty text and wasn't aborted, retry once on fast Flash Lite
        if (!fullText && !controller.signal.aborted && !useWebSearch) {
          effectiveModel = 'gemini-3.5-flash-lite';
          effectiveProvider = 'gemini';
          sendEvent('fallback', {
            fromModel: model,
            toModel: effectiveModel,
            reason: 'No text was returned by the selected model, so ByteAI retried with Gemini 3.5 Flash Lite.',
          });
          await runGeminiStream('gemini-3.5-flash-lite', false, 'minimal', 30_000);
        }
      }
    } finally {
      clearInterval(heartbeat);
      timer.record('ai_total', performance.now() - aiStart);
    }

    if (!fullText && !controller.signal.aborted) {
      throw new Error('The AI model returned an empty response. Please try again or switch models.');
    }

    const combinedSources = [...ragSources, ...webSources];
    const inputTokens =
      realInputTokens ??
      estimateTokenCount(systemParts.join('\n') + historyRows.map((h) => h.content).join('\n') + prompt);
    const outputTokens = realOutputTokens ?? estimateTokenCount(fullText + thoughtText);

    const assistantContent = fullText || '(Generation stopped before text was produced.)';
    const [savedAssistant] = ephemeral
      ? [
          {
            id: -Date.now(),
            conversationId,
            userId,
            role: 'assistant' as const,
            content: assistantContent,
            thoughtSummary: thoughtText || null,
            model: effectiveModel,
            inputTokens,
            outputTokens,
            sources: combinedSources,
            feedback: null,
            createdAt: new Date().toISOString(),
          },
        ]
      : await timer.time('db_save', () =>
          db
            .insert(messages)
            .values({
              conversationId,
              userId,
              role: 'assistant',
              content: assistantContent,
              thoughtSummary: thoughtText || null,
              model: effectiveModel,
              inputTokens,
              outputTokens,
              sources: combinedSources,
            })
            .returning(),
        );

    sendEvent('done', {
      message: savedAssistant,
      sources: combinedSources,
    });
    timer.log(
      `model=${effectiveModel} provider=${effectiveProvider} web=${Boolean(useWebSearch)}${ephemeral ? ' ephemeral=true' : ''}`,
    );
    res.end();

    // Update usage metrics and conversation metadata without delaying the user stream end
    void Promise.all([
      recordUsage(
        userId,
        effectiveModel,
        'chat',
        inputTokens,
        outputTokens,
        effectiveProvider,
        req.resolvedWorkspaceId ?? null,
      ),
      ...(ephemeral
        ? []
        : [
            db
              .update(conversations)
              .set({ model: effectiveModel, updatedAt: new Date() })
              .where(eq(conversations.id, conversationId)),
          ]),
    ]).catch((bgErr) => {
      console.error('Post-chat usage/update failed:', bgErr);
    });
  } catch (error) {
    timer.log('status=error');
    const sanitized = sanitizeApiError(error);
    if (sanitized.status === 402 || sanitized.status === 429 || sanitized.status === 503) {
      console.warn(`Streaming chat unavailable (${sanitized.status}): ${sanitized.message}`);
    } else {
      console.error('Streaming chat failed:', error);
    }
    if (!res.headersSent) {
      res.status(sanitized.status).json({ error: sanitized.message });
    } else {
      res.write(`event: error\ndata: ${JSON.stringify({ error: sanitized.message })}\n\n`);
      res.end();
    }
  }
});

export default router;
