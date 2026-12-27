import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, or, isNull } from 'drizzle-orm';
import Papa from 'papaparse';
import { db } from '../../db/index.ts';
import {
  agents,
  agentRuns,
  researchReports,
  datasets,
  meetingRecords,
  studyItems,
  documentChunks,
  documents,
  type AgentStepRecord,
  type DatasetColumnStat,
  type MeetingActionItem,
  type MessageSource,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  ai,
  audioAi,
  extractSourcesFromSteps,
  embedTexts,
  cosineSimilarity,
  keywordScore,
} from '../gemini.ts';
import { ensureBuiltInAgents, estimateTokenCount, recordUsage, logAudit } from '../../db/queries.ts';
import { ALLOWED_AUDIO_MIMES, ALLOWED_IMAGE_MIMES, sanitizeApiError } from '../security.ts';
import {
  AI_HORDE_MODELS,
  checkAiHordeImageJob,
  isAiHordeConfigured,
  startAiHordeImageJob,
} from '../horde.ts';
import { enforceRateLimitAndQuota } from '../quotas.ts';
import { RequestTimer } from '../timing.ts';

const router = Router();
router.use(requireAuth);

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

// ======================== AI AGENTS ========================

router.get('/agents', async (req: AuthRequest, res) => {
  try {
    await ensureBuiltInAgents();
    const userId = req.dbUser!.id;
    const rows = await db
      .select()
      .from(agents)
      .where(or(isNull(agents.userId), eq(agents.userId, userId)))
      .orderBy(desc(agents.isBuiltIn), desc(agents.createdAt));

    const runs = await db
      .select()
      .from(agentRuns)
      .where(eq(agentRuns.userId, userId))
      .orderBy(desc(agentRuns.createdAt))
      .limit(30);

    res.json({ agents: rows, runs });
  } catch (error) {
    console.error('Load agents failed:', error);
    res.status(500).json({ error: 'Could not load agents.' });
  }
});

router.post('/agents', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      role: z.string().min(2).max(80),
      description: z.string().min(4).max(300),
      instructions: z.string().min(10).max(4000),
      tools: z.array(z.string()).max(6).optional(),
      requiresApproval: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please complete all required agent fields.' });
      return;
    }

    const userId = req.dbUser!.id;
    const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${Date.now().toString(36)}`;
    const [created] = await db
      .insert(agents)
      .values({
        userId,
        slug,
        name: parsed.data.name.trim(),
        role: parsed.data.role.trim(),
        description: parsed.data.description.trim(),
        instructions: parsed.data.instructions.trim(),
        model: 'gemini-helium',
        tools: parsed.data.tools ?? ['memory_context'],
        isBuiltIn: false,
        requiresApproval: parsed.data.requiresApproval ?? false,
      })
      .returning();

    res.status(201).json({ agent: created });
  } catch (error) {
    console.error('Create agent failed:', error);
    res.status(500).json({ error: 'Could not create custom agent.' });
  }
});

router.delete('/agents/:id', async (req: AuthRequest, res) => {
  try {
    const agentId = Number(req.params.id);
    const deleted = await db
      .delete(agents)
      .where(
        and(
          eq(agents.id, agentId),
          eq(agents.userId, req.dbUser!.id),
          eq(agents.isBuiltIn, false),
        ),
      )
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Custom agent not found or cannot delete built-in agent.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete agent failed:', error);
    res.status(500).json({ error: 'Could not delete agent.' });
  }
});

router.post('/agents/:id/run', enforceRateLimitAndQuota({ feature: 'agent' }), async (req: AuthRequest, res) => {
  try {
    await ensureBuiltInAgents();
    const agentId = Number(req.params.id);
    const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
    if (!input || input.length > 15000) {
      res.status(400).json({ error: 'Please provide a valid task prompt for this agent.' });
      return;
    }
    const userId = req.dbUser!.id;
    const [agent] = await db
      .select()
      .from(agents)
      .where(and(eq(agents.id, agentId), or(isNull(agents.userId), eq(agents.userId, userId))))
      .limit(1);

    if (!agent) {
      res.status(404).json({ error: 'Agent not found.' });
      return;
    }

    const steps: AgentStepRecord[] = [];
    const agentTools = Array.isArray(agent.tools) ? agent.tools : [];
    const useSearch = req.body?.useWebSearch === true && agentTools.includes('google_search');
    const useRag = agentTools.includes('rag_search');
    let ragContext = '';
    const sources: MessageSource[] = [];

    steps.push({
      step: 'Plan task',
      detail: `Decomposed task for ${agent.name} (${agent.role}).`,
      status: 'completed',
      timestamp: new Date().toISOString(),
    });

    if (useRag) {
      const chunkRows = await db
        .select({
          content: documentChunks.content,
          pageRef: documentChunks.pageRef,
          embedding: documentChunks.embedding,
          documentId: documentChunks.documentId,
          docTitle: documents.title,
        })
        .from(documentChunks)
        .innerJoin(documents, eq(documentChunks.documentId, documents.id))
        .where(eq(documentChunks.userId, userId))
        .limit(80);

      if (chunkRows.length > 0) {
        let qVec: number[] = [];
        try {
          const [v] = await embedTexts([input]);
          qVec = v ?? [];
        } catch {
          qVec = [];
        }
        const top = chunkRows
          .map((c) => ({
            ...c,
            score:
              (qVec.length && c.embedding?.length ? cosineSimilarity(qVec, c.embedding) : 0) * 0.7 +
              keywordScore(input, c.content) * 0.3,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 4);
        ragContext = top.map((t) => `[${t.docTitle} ${t.pageRef}]: ${t.content}`).join('\n\n');
        for (const t of top) {
          sources.push({
            url: `#doc-${t.documentId}`,
            title: `${t.docTitle} (${t.pageRef})`,
            documentId: t.documentId,
            pageRef: t.pageRef,
          });
        }
        steps.push({
          step: 'Search knowledge base',
          detail: `Retrieved ${top.length} relevant passages from uploaded documents.`,
          status: 'completed',
          timestamp: new Date().toISOString(),
        });
      }
    }

    if (useSearch) {
      steps.push({
        step: 'Grounded web research',
        detail: 'Enabled Google Search tool for verifiable current references.',
        status: 'completed',
        timestamp: new Date().toISOString(),
      });
    }

    const promptText = ragContext
      ? `Task:\n${input}\n\nRelevant document context:\n${ragContext}`
      : input;

    let response;
    try {
      response = await ai.interactions.create({
        model: 'gemini-helium',
        input: promptText,
        system_instruction: `${agent.instructions}\n\nFormat output clearly with: 1) Approach Summary, 2) Deliverable / Findings, 3) Recommended Next Actions.`,
        generation_config: { thinking_level: 'high' },
        tools: useSearch ? [{ type: 'google_search' }] : undefined,
        store: false,
      });
    } catch (agentErr) {
      const msg = agentErr instanceof Error ? agentErr.message : String(agentErr);
      if (useSearch && (msg.includes('429') || msg.toLowerCase().includes('quota'))) {
        throw new Error(
          'Live Web Search grounding requires a billing-enabled API key quota. Turn off web search to run this agent.',
        );
      }
      throw agentErr;
    }

    const output = response.output_text ?? 'Agent produced no text output.';
    const webSources = extractSourcesFromSteps(response.steps as unknown[] | undefined);
    const allSources = [...sources, ...webSources];

    const finalStatus = agent.requiresApproval ? 'awaiting_approval' : 'completed';
    steps.push({
      step: agent.requiresApproval ? 'Human approval checkpoint' : 'Finalize deliverable',
      detail: agent.requiresApproval
        ? 'Draft ready. Review and approve before treating actions as finalized.'
        : 'Deliverable completed and logged.',
      status: agent.requiresApproval ? 'awaiting_approval' : 'completed',
      timestamp: new Date().toISOString(),
    });

    const [run] = await db
      .insert(agentRuns)
      .values({
        agentId: agent.id,
        userId,
        status: finalStatus,
        input,
        output,
        steps,
        sources: allSources,
      })
      .returning();

    await recordUsage(userId, 'gemini-helium', 'agent', estimateTokenCount(promptText), estimateTokenCount(output), 'gemini', req.resolvedWorkspaceId ?? null);
    await logAudit(userId, 'agent.run', 'agent_runs', String(run.id), { agent: agent.name, status: finalStatus });

    res.status(201).json({ run });
  } catch (error) {
    console.error('Agent run failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.post('/agents/runs/:runId/decision', async (req: AuthRequest, res) => {
  try {
    const runId = Number(req.params.runId);
    const decision = req.body?.decision === 'approve' ? 'approve' : 'reject';
    const userId = req.dbUser!.id;

    const [existing] = await db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, runId), eq(agentRuns.userId, userId)))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Agent run not found.' });
      return;
    }

    const updatedSteps: AgentStepRecord[] = (existing.steps ?? []).map((s) =>
      s.status === 'awaiting_approval'
        ? { ...s, status: decision === 'approve' ? 'approved' : 'rejected', timestamp: new Date().toISOString() }
        : s,
    );

    const [updated] = await db
      .update(agentRuns)
      .set({
        status: decision === 'approve' ? 'completed' : 'rejected',
        steps: updatedSteps,
        approvedAt: decision === 'approve' ? new Date() : null,
      })
      .where(eq(agentRuns.id, runId))
      .returning();

    await logAudit(userId, `agent.${decision}`, 'agent_runs', String(runId));
    res.json({ run: updated });
  } catch (error) {
    console.error('Agent decision failed:', error);
    res.status(500).json({ error: 'Could not record decision.' });
  }
});

// ======================== AI RESEARCH ========================

router.get('/research', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(researchReports)
      .where(eq(researchReports.userId, req.dbUser!.id))
      .orderBy(desc(researchReports.createdAt))
      .limit(40);
    res.json({ reports: rows });
  } catch (error) {
    console.error('List research failed:', error);
    res.status(500).json({ error: 'Could not load research reports.' });
  }
});

const RESEARCH_OVERALL_TIMEOUT_MS = 50_000;
const RESEARCH_HELIUM_FIRST_TOKEN_MS = 6_000;
const RESEARCH_SEARCH_FIRST_TOKEN_MS = 20_000;

const researchSchema = z.object({
  query: z.string().min(4).max(1500),
  depth: z.enum(['brief', 'comprehensive', 'executive']).default('comprehensive'),
  useWebSearch: z.boolean().optional(),
});

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let id: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_resolve, reject) => {
    id = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (id) clearTimeout(id);
  });
}

function buildResearchPrompts(query: string, depth: 'brief' | 'comprehensive' | 'executive', useWebSearch: boolean) {
  return {
    input: `Conduct ${depth} ${useWebSearch ? 'web-grounded ' : ''}research analysis on: "${query}".\n\nInclude:\n1. Executive Summary (2-4 sentences)\n2. Key Findings and comparisons\n3. Trade-offs, Risks, and Open Questions\n4. Actionable Recommendations`,
    systemInstruction: useWebSearch
      ? 'You are ByteAI Web Research. Rely strictly on live search results, distinguish verified facts from analysis, and write a clean Markdown report.'
      : 'You are ByteAI Research. Note briefly at the top that live web search is off so findings come from model knowledge rather than live browsing, then write a clear, structured Markdown briefing.',
  };
}

function extractResearchSummary(content: string): string {
  const firstPara =
    content.split('\n\n').find((p) => p.trim().length > 40 && !p.trim().startsWith('#')) ??
    content.slice(0, 260);
  return firstPara.replace(/[#*_`]/g, '').trim().slice(0, 320);
}

router.post('/research/stream', enforceRateLimitAndQuota({ feature: 'research' }), async (req: AuthRequest, res) => {
  const parsed = researchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid research topic (at least 4 characters).' });
    return;
  }

  const { query, depth, useWebSearch = false } = parsed.data;
  const { input, systemInstruction } = buildResearchPrompts(query, depth, useWebSearch);
  const timer = new RequestTimer('research/stream');
  const overallStartedAt = Date.now();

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
    if (!res.writableEnded) res.write(': keep-alive\n\n');
  }, 10_000);

  let clientClosed = false;
  res.on('close', () => {
    clearInterval(heartbeat);
    if (!res.writableEnded) clientClosed = true;
  });

  const remainingMs = () => Math.max(1_000, RESEARCH_OVERALL_TIMEOUT_MS - (Date.now() - overallStartedAt));

  let fullText = '';
  const sources: MessageSource[] = [];
  const seenUrls = new Set<string>();
  let effectiveModel = 'gemini-helium';
  let aiStart = performance.now();
  let firstTokenRecorded = false;

  const markFirstToken = () => {
    if (!firstTokenRecorded) {
      firstTokenRecorded = true;
      timer.record('ai_ttft', performance.now() - aiStart);
      sendEvent('progress', {
        stage: 'generating',
        detail: `Streaming ${depth} briefing...`,
      });
    }
  };

  const runStreamAttempt = async (
    targetModel: string,
    thinkingLevel: 'medium' | 'minimal',
    allowSearch: boolean,
    firstTokenTimeoutMs: number,
  ) => {
    let timedOut = false;
    let firstTimer: ReturnType<typeof setTimeout> | null = null;
    let overallTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTimers = () => {
      if (firstTimer) {
        clearTimeout(firstTimer);
        firstTimer = null;
      }
      if (overallTimer) {
        clearTimeout(overallTimer);
        overallTimer = null;
      }
    };

    const firstTimeoutPromise = new Promise<never>((_resolve, reject) => {
      firstTimer = setTimeout(() => {
        timedOut = true;
        reject(new Error(`RESEARCH_FIRST_TOKEN_TIMEOUT_${targetModel}`));
      }, Math.min(firstTokenTimeoutMs, remainingMs()));
    });

    const overallTimeoutPromise = new Promise<never>((_resolve, reject) => {
      overallTimer = setTimeout(() => {
        timedOut = true;
        reject(new Error('Research timed out after 50 seconds on the server. Please retry or turn off Live Web.'));
      }, remainingMs());
    });

    const execute = async () => {
      let stream;
      try {
        stream = await ai.interactions.create({
          model: targetModel,
          input,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: thinkingLevel },
          tools: allowSearch ? [{ type: 'google_search' as const }] : undefined,
          stream: true,
          store: false,
        });
      } catch (searchErr) {
        const msg = searchErr instanceof Error ? searchErr.message : String(searchErr);
        if (allowSearch && (msg.includes('429') || msg.toLowerCase().includes('quota'))) {
          throw new Error(
            'Live Web Search grounding requires a billing-enabled API key quota. Disable Live Web Search to generate a structured briefing without web browsing.',
          );
        }
        throw searchErr;
      }

      for await (const event of stream) {
        if (clientClosed || timedOut) break;
        const ev = event as {
          event_type?: string;
          delta?: {
            type?: string;
            text?: string;
            annotations?: Array<{ type?: string; url?: string; title?: string }>;
          };
          interaction?: { steps?: unknown[] };
        };

        if (ev.event_type === 'step.delta' && ev.delta) {
          if (ev.delta.type === 'text' && ev.delta.text) {
            if (firstTimer) {
              clearTimeout(firstTimer);
              firstTimer = null;
            }
            markFirstToken();
            fullText += ev.delta.text;
            sendEvent('delta', { text: ev.delta.text });
          }
          if (Array.isArray(ev.delta.annotations)) {
            for (const ann of ev.delta.annotations) {
              if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                seenUrls.add(ann.url);
                sources.push({ url: ann.url, title: ann.title });
              }
            }
          }
        } else if (ev.event_type === 'interaction.completed' && ev.interaction?.steps) {
          const extracted = extractSourcesFromSteps(ev.interaction.steps);
          for (const s of extracted) {
            if (!seenUrls.has(s.url)) {
              seenUrls.add(s.url);
              sources.push(s);
            }
          }
        }
      }
      clearTimers();
    };

    try {
      await Promise.race([execute(), firstTimeoutPromise, overallTimeoutPromise]);
    } catch (err) {
      clearTimers();
      throw err;
    }
  };

  try {
    sendEvent('progress', {
      stage: useWebSearch ? 'searching' : 'analyzing',
      detail: useWebSearch
        ? 'Searching live web sources and verifying facts...'
        : 'Analyzing topic with Gemini Helium...',
    });

    aiStart = performance.now();
    try {
      await runStreamAttempt(
        'gemini-helium',
        'medium',
        useWebSearch,
        useWebSearch ? RESEARCH_SEARCH_FIRST_TOKEN_MS : RESEARCH_HELIUM_FIRST_TOKEN_MS,
      );
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      const shouldFallback =
        !fullText &&
        !clientClosed &&
        remainingMs() > 6_000 &&
        (msg.startsWith('RESEARCH_FIRST_TOKEN_TIMEOUT_') ||
          msg.includes('503') ||
          msg.toLowerCase().includes('deadline'));

      if (!shouldFallback) {
        throw firstErr;
      }

      effectiveModel = 'gemini-3.5-flash-lite';
      sendEvent('progress', {
        stage: 'fallback',
        detail: 'Gemini Helium was slow to respond — switching to Gemini 3.5 Flash Lite for a faster briefing...',
      });
      await runStreamAttempt('gemini-3.5-flash-lite', 'minimal', false, Math.min(25_000, remainingMs()));
    } finally {
      timer.record(useWebSearch ? 'search_and_ai_total' : 'ai_total', performance.now() - aiStart);
      clearInterval(heartbeat);
    }

    if (clientClosed) {
      timer.log('status=aborted');
      return;
    }

    if (!fullText.trim()) {
      throw new Error('The AI model returned an empty research report. Please retry.');
    }

    sendEvent('progress', {
      stage: 'saving',
      detail: 'Saving briefing to your workspace...',
    });

    const summary = extractResearchSummary(fullText);
    const [created] = await timer.time('db_save', () =>
      db
        .insert(researchReports)
        .values({
          userId: req.dbUser!.id,
          query,
          depth,
          summary,
          content: fullText,
          sources,
        })
        .returning(),
    );

    sendEvent('done', { report: created, model: effectiveModel, timing: timer.summary() });
    timer.log(`model=${effectiveModel} depth=${depth} web=${useWebSearch}`);
    res.end();

    void recordUsage(
      req.dbUser!.id,
      effectiveModel,
      'research',
      estimateTokenCount(query),
      estimateTokenCount(fullText),
      'gemini',
      req.resolvedWorkspaceId ?? null,
    ).catch((err) => console.error('Research usage record failed:', err));
  } catch (error) {
    clearInterval(heartbeat);
    timer.log(`status=error web=${useWebSearch}`);
    const sanitized = sanitizeApiError(error);
    console.error('Research stream failed:', sanitized.message);
    sendEvent('error', { error: sanitized.message });
    res.end();
  }
});

router.post('/research', enforceRateLimitAndQuota({ feature: 'research' }), async (req: AuthRequest, res) => {
  const timer = new RequestTimer('research');
  try {
    const parsed = researchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid research topic.' });
      return;
    }

    const { query, depth, useWebSearch = false } = parsed.data;
    const { input, systemInstruction } = buildResearchPrompts(query, depth, useWebSearch);
    let response;
    try {
      response = await timer.time(
        useWebSearch ? 'search_and_ai' : 'ai_model',
        () =>
          withTimeout(
            ai.interactions.create({
              model: 'gemini-helium',
              input,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: 'medium' },
              tools: useWebSearch ? [{ type: 'google_search' }] : undefined,
              store: false,
            }),
            RESEARCH_OVERALL_TIMEOUT_MS,
            'Research timed out after 50 seconds on the server. Please retry or turn off Live Web.',
          ),
      );
    } catch (searchErr) {
      const msg = searchErr instanceof Error ? searchErr.message : String(searchErr);
      if (useWebSearch && (msg.includes('429') || msg.toLowerCase().includes('quota'))) {
        throw new Error(
          'Live Web Search grounding requires a billing-enabled API key quota. Disable Live Web Search to generate a structured briefing without web browsing.',
        );
      }
      throw searchErr;
    }

    const content = response.output_text ?? 'No research output returned.';
    const sources = extractSourcesFromSteps(response.steps as unknown[] | undefined);
    const summary = extractResearchSummary(content);

    const [created] = await timer.time('db_save', () =>
      db
        .insert(researchReports)
        .values({
          userId: req.dbUser!.id,
          query,
          depth,
          summary,
          content,
          sources,
        })
        .returning(),
    );

    timer.applyHeader(res);
    timer.log(`model=gemini-helium depth=${depth} web=${useWebSearch}`);
    res.status(201).json({ report: created });

    void recordUsage(
      req.dbUser!.id,
      'gemini-helium',
      'research',
      estimateTokenCount(query),
      estimateTokenCount(content),
      'gemini',
      req.resolvedWorkspaceId ?? null,
    ).catch((err) => console.error('Research usage record failed:', err));
  } catch (error) {
    timer.log('status=error');
    console.error('Research request failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.delete('/research/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db
      .delete(researchReports)
      .where(and(eq(researchReports.id, id), eq(researchReports.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete report.' });
  }
});

// ======================== DATA ANALYSIS ========================

function computeDatasetStats(rows: Record<string, unknown>[]): DatasetColumnStat[] {
  if (rows.length === 0) return [];
  const colNames = Object.keys(rows[0]).slice(0, 30);

  return colNames.map((name) => {
    const values = rows.map((r) => r[name]);
    const nonNull = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
    const nullCount = values.length - nonNull.length;
    const uniqueCount = new Set(nonNull.map((v) => String(v))).size;

    const numericVals = nonNull
      .map((v) => Number(String(v).replace(/,/g, '')))
      .filter((n) => Number.isFinite(n));

    if (nonNull.length > 0 && numericVals.length >= nonNull.length * 0.8) {
      const sorted = [...numericVals].sort((a, b) => a - b);
      const min = sorted[0];
      const max = sorted[sorted.length - 1];
      const mean = numericVals.reduce((a, b) => a + b, 0) / numericVals.length;
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      return {
        name,
        type: 'numeric',
        nullCount,
        uniqueCount,
        min: Number(min.toFixed(2)),
        max: Number(max.toFixed(2)),
        mean: Number(mean.toFixed(2)),
        median: Number(median.toFixed(2)),
      };
    }

    return {
      name,
      type: 'categorical',
      nullCount,
      uniqueCount,
    };
  });
}

router.get('/datasets', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(datasets)
      .where(eq(datasets.userId, req.dbUser!.id))
      .orderBy(desc(datasets.createdAt));
    res.json({ datasets: rows });
  } catch (error) {
    console.error('List datasets failed:', error);
    res.status(500).json({ error: 'Could not load datasets.' });
  }
});

router.post('/datasets', enforceRateLimitAndQuota({ feature: 'data' }), mediaUpload.single('file'), async (req: AuthRequest, res) => {
  try {
    let csvText = '';
    let filename = 'dataset.csv';
    let name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : '';

    if (req.file) {
      filename = req.file.originalname.slice(0, 120);
      name = name || filename.replace(/\.csv$/i, '');
      csvText = req.file.buffer.toString('utf-8');
    } else if (typeof req.body?.csvText === 'string') {
      csvText = req.body.csvText;
      name = name || 'Pasted Dataset';
    }

    if (!csvText.trim()) {
      res.status(400).json({ error: 'Please upload a CSV file or paste CSV data.' });
      return;
    }

    const parsed = Papa.parse<Record<string, string>>(csvText, {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: false,
    });

    const rows = parsed.data.slice(0, 2000);
    if (rows.length === 0) {
      res.status(400).json({ error: 'The CSV appears empty or improperly formatted.' });
      return;
    }

    const columns = computeDatasetStats(rows);
    const sampleRows = rows.slice(0, 30).map((r) => {
      const clean: Record<string, string | number | null> = {};
      for (const col of columns) {
        const raw = r[col.name];
        if (raw === undefined || raw === null || String(raw).trim() === '') {
          clean[col.name] = null;
        } else if (col.type === 'numeric') {
          const n = Number(String(raw).replace(/,/g, ''));
          clean[col.name] = Number.isFinite(n) ? n : String(raw);
        } else {
          clean[col.name] = String(raw).slice(0, 120);
        }
      }
      return clean;
    });

    const statsBrief = JSON.stringify({ rowCount: rows.length, columns }, null, 2);
    const aiRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Analyze this dataset schema and summary statistics:\n${statsBrief}\n\nSample rows:\n${JSON.stringify(sampleRows.slice(0, 6))}\n\nProvide a concise data quality assessment, key statistical observations, and 3 recommended analyses or charts.`,
      store: false,
    });
    const analysisSummary = aiRes.output_text ?? 'Dataset uploaded and profiled.';

    const [created] = await db
      .insert(datasets)
      .values({
        userId: req.dbUser!.id,
        name: name.slice(0, 120),
        filename,
        rowCount: rows.length,
        columns,
        sampleRows,
        analysisSummary,
      })
      .returning();

    await recordUsage(req.dbUser!.id, 'gemini-helium', 'data', estimateTokenCount(statsBrief), estimateTokenCount(analysisSummary), 'gemini', req.resolvedWorkspaceId ?? null);
    res.status(201).json({ dataset: created });
  } catch (error) {
    console.error('Dataset upload failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.post('/datasets/:id/analyze', enforceRateLimitAndQuota({ feature: 'data' }), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Please ask an analysis question.' });
      return;
    }

    const [ds] = await db
      .select()
      .from(datasets)
      .where(and(eq(datasets.id, id), eq(datasets.userId, req.dbUser!.id)))
      .limit(1);

    if (!ds) {
      res.status(404).json({ error: 'Dataset not found.' });
      return;
    }

    const context = `Dataset: ${ds.name} (${ds.rowCount} rows)\nColumns & Stats:\n${JSON.stringify(ds.columns, null, 2)}\nSample Rows:\n${JSON.stringify(ds.sampleRows?.slice(0, 20), null, 2)}`;
    const response = await ai.interactions.create({
      model: 'gemini-helium',
      input: `${context}\n\nQuestion: ${question}\n\nAnswer precisely using the real computed statistics and sample rows above. State clearly if deeper full-row computation is needed.`,
      generation_config: { thinking_level: 'high' },
      store: false,
    });

    const answer = response.output_text ?? 'No answer generated.';
    await recordUsage(req.dbUser!.id, 'gemini-helium', 'data', estimateTokenCount(context + question), estimateTokenCount(answer), 'gemini', req.resolvedWorkspaceId ?? null);
    res.json({ answer });
  } catch (error) {
    console.error('Dataset analyze failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.delete('/datasets/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(datasets).where(and(eq(datasets.id, id), eq(datasets.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete dataset.' });
  }
});

// ======================== CODE ASSISTANT ========================

router.post('/code/assist', enforceRateLimitAndQuota({ feature: 'code' }), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      mode: z.enum(['generate', 'explain', 'debug', 'review', 'refactor', 'tests', 'docs']),
      language: z.string().min(1).max(40),
      prompt: z.string().min(3).max(20000),
      code: z.string().max(40000).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid prompt and language.' });
      return;
    }

    const { mode, language, prompt, code } = parsed.data;
    const modeInstructions: Record<string, string> = {
      generate: 'Write clean, production-grade, well-typed code with brief design notes.',
      explain: 'Explain the code clearly section by section, including complexity and data flow.',
      debug: 'Identify the root cause of the bug, explain why it occurs, and provide the exact fixed code.',
      review: 'Conduct a thorough code review covering correctness, security, edge cases, maintainability, and performance.',
      refactor: 'Refactor for clarity, modularity, and best practices while preserving exact behavior.',
      tests: 'Generate comprehensive unit tests covering happy paths, boundaries, and error cases.',
      docs: 'Generate crisp documentation, docstrings, usage examples, and parameter descriptions.',
    };

    const userInput = code?.trim()
      ? `Language: ${language}\nTask: ${prompt}\n\nCode:\n\`\`\`${language}\n${code}\n\`\`\``
      : `Language: ${language}\nTask: ${prompt}`;

    const response = await ai.interactions.create({
      model: 'gemini-helium',
      input: userInput,
      system_instruction: `You are ByteAI Code Assistant, a principal software engineer. ${modeInstructions[mode]} Always fence code blocks with the language identifier.`,
      generation_config: { thinking_level: 'high' },
      store: false,
    });

    const result = response.output_text ?? 'No output generated.';
    await recordUsage(req.dbUser!.id, 'gemini-helium', 'code', estimateTokenCount(userInput), estimateTokenCount(result), 'gemini', req.resolvedWorkspaceId ?? null);
    res.json({ result });
  } catch (error) {
    console.error('Code assist failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

// ======================== VISION STUDIO ========================

router.post('/vision/analyze', enforceRateLimitAndQuota({ feature: 'vision' }), mediaUpload.single('image'), async (req: AuthRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please upload an image file.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
      res.status(400).json({ error: 'Only PNG, JPEG, WebP, and GIF images are supported.' });
      return;
    }

    const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'qa';
    const prompt = typeof req.body?.prompt === 'string' && req.body.prompt.trim()
      ? req.body.prompt.trim()
      : mode === 'reverse-prompt'
        ? 'Reverse-engineer a detailed, reusable AI image generation prompt that recreates the subject, composition, camera angle, lens, lighting, color palette, style, and atmosphere of this image. Include a short "Negative Prompt:" line at the end.'
        : mode === 'ocr'
          ? 'Extract all visible text accurately preserving layout.'
          : mode === 'caption'
            ? 'Write a clear, descriptive caption and list key visual elements.'
            : mode === 'document'
              ? 'Analyze this visual document or chart and summarize its key facts, labels, and numbers.'
              : 'Describe this image clearly and answer any implicit visual questions.';

    const base64Data = req.file.buffer.toString('base64');
    const response = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        { type: 'image', mime_type: req.file.mimetype, data: base64Data },
        { type: 'text', text: prompt },
      ],
      store: false,
    });

    const result = response.output_text ?? 'No visual analysis generated.';
    await recordUsage(req.dbUser!.id, 'gemini-helium', 'vision', estimateTokenCount(prompt) + 258, estimateTokenCount(result), 'gemini', req.resolvedWorkspaceId ?? null);
    res.json({ result });
  } catch (error) {
    console.error('Vision analysis failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

const imagePromptSchema = z.object({
  idea: z.string().trim().min(3, 'Please describe the image you want to create.').max(1000),
  style: z.string().trim().max(80).default('Photorealistic'),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '21:9']).default('16:9'),
  lighting: z.string().trim().max(80).default('Golden Hour'),
  mood: z.string().trim().max(80).default('Cinematic'),
  detailLevel: z.enum(['concise', 'balanced', 'ultra']).default('balanced'),
  includeNegative: z.boolean().default(true),
});

interface GeneratedPromptPayload {
  mainPrompt: string;
  negativePrompt: string;
  shortTitle: string;
  tips: string[];
  variations: Array<{ label: string; prompt: string }>;
}

router.post('/vision/generate-prompt', enforceRateLimitAndQuota({ feature: 'vision_prompt' }), async (req: AuthRequest, res) => {
  const parsed = imagePromptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid image prompt request.' });
    return;
  }

  const { idea, style, aspectRatio, lighting, mood, detailLevel, includeNegative } = parsed.data;
  const lengthGuide =
    detailLevel === 'concise'
      ? 'Keep mainPrompt punchy and focused (25-45 words).'
      : detailLevel === 'ultra'
        ? 'Make mainPrompt richly detailed (90-140 words) with camera optics, materials, atmosphere, and composition.'
        : 'Keep mainPrompt balanced and evocative (50-85 words).';

  const userPrompt = [
    `Craft a professional AI image prompt from this idea: "${idea}"`,
    `Style: ${style}`,
    `Aspect ratio: ${aspectRatio}`,
    `Lighting: ${lighting}`,
    `Mood: ${mood}`,
    lengthGuide,
    includeNegative
      ? 'Provide a targeted negativePrompt listing artifacts/elements to avoid.'
      : 'Set negativePrompt to an empty string.',
    'Also provide a short 3-6 word title, 3 practical composition tips, and 2 distinct variations (different angle, lens, or artistic twist).',
  ].join('\n');

  try {
    const response = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: userPrompt,
      system_instruction:
        'You are ByteAI Image Prompt Studio, an expert prompt engineer for modern AI image generators. Return strictly valid JSON matching the requested schema. Do not wrap in commentary.',
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            shortTitle: { type: 'string' },
            mainPrompt: { type: 'string' },
            negativePrompt: { type: 'string' },
            tips: { type: 'array', items: { type: 'string' } },
            variations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  prompt: { type: 'string' },
                },
                required: ['label', 'prompt'],
              },
            },
          },
          required: ['shortTitle', 'mainPrompt', 'negativePrompt', 'tips', 'variations'],
        },
      },
      store: false,
    });

    const fallback: GeneratedPromptPayload = {
      shortTitle: idea.slice(0, 48),
      mainPrompt: response.output_text?.trim() || `${idea}, ${style}, ${lighting}, ${mood}, aspect ratio ${aspectRatio}`,
      negativePrompt: includeNegative ? 'blurry, low resolution, watermark, text, distorted anatomy' : '',
      tips: [
        'Lead with the primary subject before layering lighting and style cues.',
        `Match the composition framing to the ${aspectRatio} aspect ratio.`,
        'Swap one lighting modifier at a time when iterating on mood.',
      ],
      variations: [],
    };

    const payload = safeJsonParse<GeneratedPromptPayload>(response.output_text, fallback);
    if (!payload.mainPrompt?.trim()) {
      throw new Error('The AI model returned an empty prompt. Please try again.');
    }

    await recordUsage(
      req.dbUser!.id,
      'gemini-3.5-flash-lite',
      'vision',
      estimateTokenCount(userPrompt),
      estimateTokenCount(response.output_text ?? payload.mainPrompt),
      'gemini',
      req.resolvedWorkspaceId ?? null,
    );

    res.json({
      shortTitle: payload.shortTitle || fallback.shortTitle,
      mainPrompt: payload.mainPrompt.trim(),
      negativePrompt: includeNegative ? (payload.negativePrompt ?? '').trim() : '',
      tips: Array.isArray(payload.tips) ? payload.tips.slice(0, 4) : fallback.tips,
      variations: Array.isArray(payload.variations) ? payload.variations.slice(0, 3) : [],
      aspectRatio,
      style,
      lighting,
      mood,
    });
  } catch (error) {
    console.error('Image prompt generation failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

const hordeGenerateSchema = z.object({
  prompt: z.string().trim().min(3, 'Please provide a prompt to generate an image.').max(1500),
  negativePrompt: z.string().trim().max(800).optional(),
  aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4', '21:9']).default('1:1'),
  steps: z.number().int().min(10).max(40).default(20),
  model: z.string().trim().max(100).default('auto'),
});

router.get('/vision/horde/status', (_req: AuthRequest, res) => {
  res.json({
    configured: isAiHordeConfigured(),
    models: AI_HORDE_MODELS,
  });
});

router.post('/vision/horde/generate', enforceRateLimitAndQuota({ feature: 'vision_horde' }), async (req: AuthRequest, res) => {
  const parsed = hordeGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AI Horde generation request.' });
    return;
  }

  try {
    const job = await startAiHordeImageJob(parsed.data);
    await recordUsage(
      req.dbUser!.id,
      `aihorde:${parsed.data.model || 'auto'}`,
      'vision',
      estimateTokenCount(parsed.data.prompt),
      256,
      'aihorde',
      req.resolvedWorkspaceId ?? null,
    );
    res.status(202).json(job);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'AI Horde generation failed.';
    const status = /not configured/i.test(msg) ? 503 : /authentication failed/i.test(msg) ? 401 : /rate limit|kudos/i.test(msg) ? 429 : 502;
    res.status(status).json({ error: msg });
  }
});

router.get('/vision/horde/job/:id', async (req: AuthRequest, res) => {
  try {
    const status = await checkAiHordeImageJob(String(req.params.id ?? ''));
    res.json(status);
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Could not check AI Horde job status.';
    const status = /invalid/i.test(msg) ? 400 : 502;
    res.status(status).json({ error: msg });
  }
});

// ======================== VOICE ASSISTANT ========================

router.post('/voice/transcribe', enforceRateLimitAndQuota({ feature: 'voice' }), mediaUpload.single('audio'), async (req: AuthRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please upload or record an audio clip.' });
      return;
    }
    const mime = req.file.mimetype.split(';')[0].trim();
    if (!ALLOWED_AUDIO_MIMES.has(mime)) {
      res.status(400).json({ error: `Unsupported audio format (${mime}).` });
      return;
    }
    const languageHint = typeof req.body?.language === 'string' ? req.body.language : 'auto';
    const base64Audio = req.file.buffer.toString('base64');

    const promptText =
      languageHint === 'ta'
        ? 'Transcribe this Tamil audio accurately.'
        : languageHint === 'en'
          ? 'Transcribe this English audio accurately.'
          : 'Transcribe this audio accurately in its original language (e.g., English or Tamil).';

    const response = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'audio', data: base64Audio, mime_type: mime },
        { type: 'text', text: promptText },
      ],
      store: false,
    });

    const transcript = (response.output_text ?? '').trim();
    await recordUsage(req.dbUser!.id, 'gemini-3.5-transcribe', 'voice', 200, estimateTokenCount(transcript), 'gemini', req.resolvedWorkspaceId ?? null);
    res.json({ transcript });
  } catch (error) {
    console.error('Voice transcribe failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.post('/voice/tts', enforceRateLimitAndQuota({ feature: 'voice' }), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      text: z.string().min(1).max(2000),
      voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).default('Kore'),
      language: z.string().max(16).default('en-US'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide text (up to 2000 characters) to synthesize.' });
      return;
    }

    const response = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: parsed.data.text,
          annotations: [{ type: 'speech_metadata', style: 'Clear, natural, calm assistant' }],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ language: parsed.data.language, voice: parsed.data.voice }],
      },
      store: false,
    });

    const audioData = response.output_audio?.data;
    if (!audioData) {
      res.status(502).json({ error: 'Speech synthesis did not return audio data.' });
      return;
    }

    await recordUsage(req.dbUser!.id, 'gemini-3.8-flash-lite-tts', 'voice', estimateTokenCount(parsed.data.text), 120, 'gemini', req.resolvedWorkspaceId ?? null);
    res.json({ audioBase64: audioData, mimeType: 'audio/wav' });
  } catch (error) {
    console.error('Voice TTS failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

// ======================== MEETING ASSISTANT ========================

router.get('/meetings', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(meetingRecords)
      .where(eq(meetingRecords.userId, req.dbUser!.id))
      .orderBy(desc(meetingRecords.createdAt));
    res.json({ meetings: rows });
  } catch {
    res.status(500).json({ error: 'Could not load meetings.' });
  }
});

router.post('/meetings', enforceRateLimitAndQuota({ feature: 'meeting' }), mediaUpload.single('audio'), async (req: AuthRequest, res) => {
  try {
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 140)
        : 'Meeting Notes';
    let transcript =
      typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';

    if (req.file) {
      const mime = req.file.mimetype.split(';')[0].trim();
      if (!ALLOWED_AUDIO_MIMES.has(mime)) {
        res.status(400).json({ error: `Unsupported audio format (${mime}).` });
        return;
      }
      const trRes = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          { type: 'audio', data: req.file.buffer.toString('base64'), mime_type: mime },
          { type: 'text', text: 'Transcribe this meeting with speaker labels where clear (e.g., Speaker 1, Speaker 2).' },
        ],
        store: false,
      });
      transcript = (trRes.output_text ?? '').trim();
    }

    if (!transcript || transcript.length < 15) {
      res.status(400).json({ error: 'Upload meeting audio or paste at least 15 characters of transcript.' });
      return;
    }

    const structRes = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Extract structured meeting notes from this transcript:\n\n${transcript.slice(0, 28000)}`,
      system_instruction: 'Return crisp executive summary, key bullet points, and concrete action items with owners and priorities.',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            actionItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  task: { type: 'string' },
                  owner: { type: 'string' },
                  priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                  due: { type: 'string' },
                },
                required: ['task', 'owner', 'priority'],
              },
            },
          },
          required: ['summary', 'keyPoints', 'actionItems'],
        },
      },
      store: false,
    });

    const parsedJson = safeJsonParse<{
      summary?: string;
      keyPoints?: string[];
      actionItems?: MeetingActionItem[];
    }>(structRes.output_text, {});

    const [created] = await db
      .insert(meetingRecords)
      .values({
        userId: req.dbUser!.id,
        title,
        transcript,
        summary: parsedJson.summary ?? 'Summary generated.',
        keyPoints: Array.isArray(parsedJson.keyPoints) ? parsedJson.keyPoints : [],
        actionItems: Array.isArray(parsedJson.actionItems) ? parsedJson.actionItems : [],
      })
      .returning();

    await recordUsage(req.dbUser!.id, 'gemini-helium', 'meeting', estimateTokenCount(transcript), 400, 'gemini', req.resolvedWorkspaceId ?? null);
    res.status(201).json({ meeting: created });
  } catch (error) {
    console.error('Meeting processing failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.delete('/meetings/:id', async (req: AuthRequest, res) => {
  try {
    await db
      .delete(meetingRecords)
      .where(and(eq(meetingRecords.id, Number(req.params.id)), eq(meetingRecords.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete meeting record.' });
  }
});

// ======================== AI TEACHER / EDUCATION ========================

router.get('/education', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(studyItems)
      .where(eq(studyItems.userId, req.dbUser!.id))
      .orderBy(desc(studyItems.createdAt))
      .limit(50);
    res.json({ items: rows });
  } catch {
    res.status(500).json({ error: 'Could not load study materials.' });
  }
});

router.post('/education/generate', enforceRateLimitAndQuota({ feature: 'education' }), async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      topic: z.string().min(2).max(200),
      kind: z.enum(['explanation', 'quiz', 'flashcards', 'plan']),
      level: z.enum(['beginner', 'intermediate', 'advanced']).default('intermediate'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid study topic.' });
      return;
    }

    const { topic, kind, level } = parsed.data;
    let content: Record<string, unknown> = {};

    if (kind === 'quiz') {
      const r = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create a 5-question multiple-choice quiz on "${topic}" at an ${level} level with concise explanations.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              questions: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    options: { type: 'array', items: { type: 'string' } },
                    correctIndex: { type: 'integer' },
                    explanation: { type: 'string' },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['questions'],
          },
        },
        store: false,
      });
      content = safeJsonParse<Record<string, unknown>>(r.output_text, { questions: [] });
    } else if (kind === 'flashcards') {
      const r = await ai.interactions.create({
        model: 'gemini-helium',
        input: `Create 6 concise study flashcards for "${topic}" at an ${level} level.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    front: { type: 'string' },
                    back: { type: 'string' },
                  },
                  required: ['front', 'back'],
                },
              },
            },
            required: ['cards'],
          },
        },
        store: false,
      });
      content = safeJsonParse<Record<string, unknown>>(r.output_text, { cards: [] });
    } else {
      const prompt =
        kind === 'plan'
          ? `Build a focused 7-day learning plan for "${topic}" at an ${level} level with daily objectives, practice exercises, and milestones.`
          : `Teach "${topic}" clearly for an ${level} learner: core intuition, structured explanation, worked example, common pitfalls, and summary notes.`;
      const r = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: 'You are ByteAI Teacher. Teach clearly and practically using clean Markdown.',
        store: false,
      });
      content = { markdown: r.output_text ?? '' };
    }

    const [created] = await db
      .insert(studyItems)
      .values({
        userId: req.dbUser!.id,
        topic,
        kind,
        content,
      })
      .returning();

    await recordUsage(req.dbUser!.id, 'gemini-helium', 'education', estimateTokenCount(topic), 450, 'gemini', req.resolvedWorkspaceId ?? null);
    res.status(201).json({ item: created });
  } catch (error) {
    console.error('Education generate failed:', error);
    const sanitized = sanitizeApiError(error);
    res.status(sanitized.status).json({ error: sanitized.message });
  }
});

router.patch('/education/:id/score', async (req: AuthRequest, res) => {
  try {
    const score = Number(req.body?.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      res.status(400).json({ error: 'Score must be 0–100.' });
      return;
    }
    const [updated] = await db
      .update(studyItems)
      .set({ score: Math.round(score) })
      .where(and(eq(studyItems.id, Number(req.params.id)), eq(studyItems.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Study item not found.' });
      return;
    }
    res.json({ item: updated });
  } catch {
    res.status(500).json({ error: 'Could not save quiz score.' });
  }
});

router.delete('/education/:id', async (req: AuthRequest, res) => {
  try {
    await db
      .delete(studyItems)
      .where(and(eq(studyItems.id, Number(req.params.id)), eq(studyItems.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete study item.' });
  }
});

export default router;
