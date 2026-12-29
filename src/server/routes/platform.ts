import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  users,
  projects,
  workspaces,
  workspaceMembers,
  providerConfigs,
  usageRecords,
  auditLogs,
  conversations,
  documents,
  messages,
} from '../../db/schema.ts';
import { requireAuth, requireAdmin, type AuthRequest } from '../../middleware/auth.ts';
import { getModelCatalog } from '../gemini.ts';
import { isCohereConfigured } from '../cohere.ts';
import { isOpenRouterConfigured } from '../openrouter.ts';
import { isGroqConfigured } from '../groq.ts';
import { isOllamaConfigured } from '../ollama.ts';
import { isCloudflareConfigured } from '../cloudflare.ts';
import { generateInviteCode, invalidateUserCache, logAudit, toSafeUser } from '../../db/queries.ts';
import { isPrivateOrLoopbackHost, validateExternalEndpointUrl } from '../security.ts';

const router = Router();
router.use(requireAuth);

// ======================== USER PROFILE ========================

router.get('/users/me', async (req: AuthRequest, res) => {
  res.json({ user: req.dbUser });
});

router.patch('/users/me', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      displayName: z.string().min(1).max(80).optional(),
      memoryEnabled: z.boolean().optional(),
      defaultModel: z
        .enum([
          'gemini-helium',
          'gemini-3.5-flash-lite',
          'command-a-03-2025',
          'command-r-plus-08-2024',
          'command-r-08-2024',
          'command-r7b-12-2024',
          'meta-llama/llama-3.3-70b-instruct',
          'qwen/qwen-2.5-coder-32b-instruct',
          'google/gemma-3-27b-it',
          'openai/gpt-oss-20b',
          'gemma4:31b',
          'kimi-k2.6',
          'glm-5.3',
          'nemotron-3-super',
        ])
        .optional(),
      defaultThinkingLevel: z.enum(['high', 'medium', 'low', 'minimal']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.displayName !== undefined) updates.displayName = parsed.data.displayName.trim();
    if (parsed.data.memoryEnabled !== undefined) updates.memoryEnabled = parsed.data.memoryEnabled;
    if (parsed.data.defaultModel !== undefined) updates.defaultModel = parsed.data.defaultModel;
    if (parsed.data.defaultThinkingLevel !== undefined) updates.defaultThinkingLevel = parsed.data.defaultThinkingLevel;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, req.dbUser!.id))
      .returning();

    invalidateUserCache(req.dbUser!.uid);
    res.json({ user: toSafeUser(updated) });
  } catch (error) {
    console.error('Update user failed:', error);
    res.status(500).json({ error: 'Could not update profile settings.' });
  }
});

router.delete('/users/me', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    await logAudit(userId, 'user.delete', 'users', String(userId));
    await db.delete(users).where(eq(users.id, userId));
    invalidateUserCache(req.dbUser!.uid);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete account data.' });
  }
});

// ======================== MODELS & PROVIDERS ========================

router.get('/models', async (req: AuthRequest, res) => {
  try {
    const customProviders = await db
      .select()
      .from(providerConfigs)
      .where(eq(providerConfigs.userId, req.dbUser!.id))
      .orderBy(desc(providerConfigs.createdAt));

    res.json({
      models: getModelCatalog(),
      cohereConfigured: isCohereConfigured(),
      openrouterConfigured: isOpenRouterConfigured(),
      groqConfigured: isGroqConfigured(),
      ollamaConfigured: isOllamaConfigured(),
      cloudflareConfigured: isCloudflareConfigured(),
      customProviders,
    });
  } catch {
    res.status(500).json({ error: 'Could not load model catalog.' });
  }
});

router.post('/providers', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      providerType: z.enum(['ollama', 'compatible']),
      baseUrl: z.string().min(8).max(240),
      defaultModel: z.string().max(100).optional(),
      supportsVision: z.boolean().optional(),
      supportsTools: z.boolean().optional(),
      notes: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid endpoint details.' });
      return;
    }

    const urlCheck = validateExternalEndpointUrl(parsed.data.baseUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    const [created] = await db
      .insert(providerConfigs)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name.trim(),
        providerType: parsed.data.providerType,
        baseUrl: parsed.data.baseUrl.trim(),
        defaultModel: parsed.data.defaultModel?.trim() ?? '',
        supportsVision: parsed.data.supportsVision ?? false,
        supportsTools: parsed.data.supportsTools ?? false,
        notes: parsed.data.notes?.trim() ?? '',
        enabled: true,
      })
      .returning();

    await logAudit(req.dbUser!.id, 'provider.create', 'provider_configs', String(created.id), {
      providerType: created.providerType,
      name: created.name,
    });
    res.status(201).json({ provider: created });
  } catch {
    res.status(500).json({ error: 'Could not save provider configuration.' });
  }
});

router.post('/providers/:id/check', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const [prov] = await db
      .select()
      .from(providerConfigs)
      .where(and(eq(providerConfigs.id, id), eq(providerConfigs.userId, req.dbUser!.id)))
      .limit(1);

    if (!prov) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }

    if (isPrivateOrLoopbackHost(prov.baseUrl)) {
      res.json({
        reachable: false,
        note: 'Private/local endpoint saved for self-hosted deployments. Cloud servers cannot probe localhost or private LAN addresses directly.',
      });
      return;
    }

    const checkUrl =
      prov.providerType === 'ollama'
        ? `${prov.baseUrl.replace(/\/$/, '')}/api/tags`
        : `${prov.baseUrl.replace(/\/$/, '')}/models`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const probe = await fetch(checkUrl, { method: 'GET', signal: controller.signal });
      clearTimeout(timeout);
      res.json({
        reachable: probe.ok,
        status: probe.status,
        note: probe.ok
          ? 'Endpoint responded successfully.'
          : `Endpoint responded with HTTP ${probe.status}. Verify endpoint path and authentication.`,
      });
    } catch {
      clearTimeout(timeout);
      res.json({
        reachable: false,
        note: 'Endpoint timed out or could not be reached from the server.',
      });
    }
  } catch {
    res.status(500).json({ error: 'Health check failed.' });
  }
});

router.delete('/providers/:id', async (req: AuthRequest, res) => {
  try {
    await db
      .delete(providerConfigs)
      .where(and(eq(providerConfigs.id, Number(req.params.id)), eq(providerConfigs.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not remove provider.' });
  }
});

// ======================== PROJECTS ========================

router.get('/projects', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, req.dbUser!.id))
      .orderBy(desc(projects.updatedAt));
    res.json({ projects: rows });
  } catch {
    res.status(500).json({ error: 'Could not load projects.' });
  }
});

router.post('/projects', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(400).optional(),
      systemPrompt: z.string().max(4000).optional(),
      workspaceId: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid project name.' });
      return;
    }

    const [created] = await db
      .insert(projects)
      .values({
        userId: req.dbUser!.id,
        workspaceId: parsed.data.workspaceId ?? null,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? '',
        systemPrompt: parsed.data.systemPrompt?.trim() ?? '',
      })
      .returning();

    res.status(201).json({ project: created });
  } catch {
    res.status(500).json({ error: 'Could not create project.' });
  }
});

router.delete('/projects/:id', async (req: AuthRequest, res) => {
  try {
    await db
      .delete(projects)
      .where(and(eq(projects.id, Number(req.params.id)), eq(projects.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete project.' });
  }
});

// ======================== WORKSPACES ========================

router.get('/workspaces', async (req: AuthRequest, res) => {
  try {
    const userId = req.dbUser!.id;
    const memberRows = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        description: workspaces.description,
        inviteCode: workspaces.inviteCode,
        ownerId: workspaces.ownerId,
        createdAt: workspaces.createdAt,
        memberRole: workspaceMembers.role,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId))
      .orderBy(desc(workspaces.createdAt));

    const enriched = await Promise.all(
      memberRows.map(async (ws) => {
        const members = await db
          .select({
            id: users.id,
            displayName: users.displayName,
            email: users.email,
            role: workspaceMembers.role,
          })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(eq(workspaceMembers.workspaceId, ws.id));
        return { ...ws, members };
      }),
    );

    res.json({ workspaces: enriched });
  } catch (error) {
    console.error('List workspaces failed:', error);
    res.status(500).json({ error: 'Could not load workspaces.' });
  }
});

router.post('/workspaces', async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(100),
      description: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a workspace name.' });
      return;
    }

    const userId = req.dbUser!.id;
    const [created] = await db
      .insert(workspaces)
      .values({
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() ?? '',
        inviteCode: generateInviteCode(),
        ownerId: userId,
      })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: created.id,
      userId,
      role: 'owner',
    });

    await logAudit(userId, 'workspace.create', 'workspaces', String(created.id), { name: created.name });
    res.status(201).json({ workspace: created });
  } catch {
    res.status(500).json({ error: 'Could not create workspace.' });
  }
});

router.post('/workspaces/join', async (req: AuthRequest, res) => {
  try {
    const code = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim().toUpperCase() : '';
    if (!code) {
      res.status(400).json({ error: 'Enter a valid invite code.' });
      return;
    }
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.inviteCode, code)).limit(1);
    if (!ws) {
      res.status(404).json({ error: 'No workspace matches that invite code.' });
      return;
    }
    await db
      .insert(workspaceMembers)
      .values({
        workspaceId: ws.id,
        userId: req.dbUser!.id,
        role: 'member',
      })
      .onConflictDoNothing();

    res.json({ workspace: ws });
  } catch {
    res.status(500).json({ error: 'Could not join workspace.' });
  }
});

router.delete('/workspaces/:id', async (req: AuthRequest, res) => {
  try {
    const wsId = Number(req.params.id);
    const deleted = await db
      .delete(workspaces)
      .where(and(eq(workspaces.id, wsId), eq(workspaces.ownerId, req.dbUser!.id)))
      .returning();
    if (deleted.length === 0) {
      res.status(404).json({ error: 'Workspace not found or only owner can delete it.' });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Could not delete workspace.' });
  }
});

// ======================== PERSONAL USAGE ========================

router.get('/usage/me', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(usageRecords)
      .where(eq(usageRecords.userId, req.dbUser!.id))
      .orderBy(desc(usageRecords.createdAt))
      .limit(200);

    const totalInput = rows.reduce((a, r) => a + r.inputTokens, 0);
    const totalOutput = rows.reduce((a, r) => a + r.outputTokens, 0);
    const totalCost = rows.reduce((a, r) => a + r.estimatedCostUsd, 0);

    res.json({
      plan: req.dbUser!.plan,
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
      estimatedCostUsd: Number(totalCost.toFixed(4)),
      records: rows.slice(0, 40),
    });
  } catch {
    res.status(500).json({ error: 'Could not load usage metrics.' });
  }
});

// ======================== ANALYTICS & ADMIN ========================

function resolveProviderLabel(model: string): string {
  const lower = model.toLowerCase();
  if (lower.startsWith('gemini') || lower.includes('veo') || lower.includes('lyria')) return 'Google Gemini';
  if (lower.startsWith('command-')) return 'Cohere';
  if (lower === 'openai/gpt-oss-20b') return 'Groq';
  if (lower.includes('/')) return 'OpenRouter';
  if (
    lower === 'gemma4:31b' ||
    lower === 'kimi-k2.6' ||
    lower === 'glm-5.3' ||
    lower === 'nemotron-3-super'
  ) {
    return 'Ollama Cloud';
  }
  return 'Ollama';
}

function getIsoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function computeAnalyticsOverview(opts: { userId: number | null; days: number }) {
  const { userId, days } = opts;
  const since = new Date(Date.now() - days * 86400000);

  const convWhere = userId
    ? and(eq(conversations.userId, userId), gte(conversations.createdAt, since))
    : gte(conversations.createdAt, since);

  const convAllWhere = userId ? eq(conversations.userId, userId) : undefined;

  const usageWhere = userId
    ? and(eq(usageRecords.userId, userId), gte(usageRecords.createdAt, since))
    : gte(usageRecords.createdAt, since);

  const docWhere = userId
    ? and(eq(documents.userId, userId), gte(documents.createdAt, since))
    : gte(documents.createdAt, since);

  const [convRows, allConvCount, usageRows, docRows] = await Promise.all([
    db
      .select({ id: conversations.id, model: conversations.model, createdAt: conversations.createdAt })
      .from(conversations)
      .where(convWhere),
    convAllWhere
      ? db.select({ count: sql<number>`count(*)::int` }).from(conversations).where(convAllWhere)
      : db.select({ count: sql<number>`count(*)::int` }).from(conversations),
    db
      .select()
      .from(usageRecords)
      .where(usageWhere)
      .orderBy(desc(usageRecords.createdAt))
      .limit(2000),
    db
      .select({
        id: documents.id,
        sizeBytes: documents.sizeBytes,
        chunkCount: documents.chunkCount,
        status: documents.status,
        createdAt: documents.createdAt,
      })
      .from(documents)
      .where(docWhere),
  ]);

  // Total messages in range scoped to user if needed
  let totalMessages = 0;
  let activeConversations = 0;
  if (userId) {
    const [msgStats] = await db
      .select({
        count: sql<number>`count(*)::int`,
        activeConvs: sql<number>`count(distinct case when ${messages.role} = 'assistant' then ${messages.conversationId} end)::int`,
      })
      .from(messages)
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .where(and(eq(conversations.userId, userId), gte(messages.createdAt, since)));
    totalMessages = msgStats?.count ?? 0;
    activeConversations = msgStats?.activeConvs ?? 0;
  } else {
    const [msgStats] = await db
      .select({
        count: sql<number>`count(*)::int`,
        activeConvs: sql<number>`count(distinct case when ${messages.role} = 'assistant' then ${messages.conversationId} end)::int`,
      })
      .from(messages)
      .where(gte(messages.createdAt, since));
    totalMessages = msgStats?.count ?? 0;
    activeConversations = msgStats?.activeConvs ?? 0;
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let estimatedCostUsd = 0;

  const byFeatureMap = new Map<string, number>();
  const byModelMap = new Map<
    string,
    { provider: string; model: string; requests: number; inputTokens: number; outputTokens: number; totalTokens: number }
  >();
  const byProviderMap = new Map<
    string,
    { provider: string; requests: number; inputTokens: number; outputTokens: number; totalTokens: number }
  >();
  const byDayMap = new Map<string, { day: string; tokens: number; inputTokens: number; outputTokens: number; requests: number }>();
  const byWeekMap = new Map<string, { week: string; tokens: number; requests: number }>();

  for (const r of usageRows) {
    const inTok = r.inputTokens ?? 0;
    const outTok = r.outputTokens ?? 0;
    const tok = inTok + outTok;
    inputTokens += inTok;
    outputTokens += outTok;
    estimatedCostUsd += r.estimatedCostUsd ?? 0;

    const provider = resolveProviderLabel(r.model);
    byFeatureMap.set(r.feature, (byFeatureMap.get(r.feature) ?? 0) + tok);

    const mCur = byModelMap.get(r.model) ?? {
      provider,
      model: r.model,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
    mCur.requests += 1;
    mCur.inputTokens += inTok;
    mCur.outputTokens += outTok;
    mCur.totalTokens += tok;
    byModelMap.set(r.model, mCur);

    const pCur = byProviderMap.get(provider) ?? {
      provider,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
    pCur.requests += 1;
    pCur.inputTokens += inTok;
    pCur.outputTokens += outTok;
    pCur.totalTokens += tok;
    byProviderMap.set(provider, pCur);

    const createdDate = new Date(r.createdAt);
    const day = createdDate.toISOString().slice(0, 10);
    const dCur = byDayMap.get(day) ?? { day, tokens: 0, inputTokens: 0, outputTokens: 0, requests: 0 };
    dCur.tokens += tok;
    dCur.inputTokens += inTok;
    dCur.outputTokens += outTok;
    dCur.requests += 1;
    byDayMap.set(day, dCur);

    const week = getIsoWeekKey(createdDate);
    const wCur = byWeekMap.get(week) ?? { week, tokens: 0, requests: 0 };
    wCur.tokens += tok;
    wCur.requests += 1;
    byWeekMap.set(week, wCur);
  }

  // Document processing breakdown
  let storageBytes = 0;
  let indexedChunks = 0;
  let pending = 0;
  let processing = 0;
  let completed = 0;
  let failed = 0;

  for (const d of docRows) {
    storageBytes += Number(d.sizeBytes ?? 0);
    indexedChunks += Number(d.chunkCount ?? 0);
    const st = (d.status || '').toLowerCase();
    if (st === 'completed' || st === 'indexed' || st === 'ready') completed += 1;
    else if (st === 'processing') processing += 1;
    else if (st === 'failed' || st === 'error') failed += 1;
    else pending += 1;
  }

  const byModelDetailed = Array.from(byModelMap.values()).sort((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens);
  const byProviderDetailed = Array.from(byProviderMap.values()).sort((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens);

  const [uCount] = userId ? [{ count: 1 }] : await db.select({ count: sql<number>`count(*)::int` }).from(users);

  return {
    rangeDays: days,
    totals: {
      users: uCount?.count ?? 0,
      conversations: convRows.length,
      allConversations: allConvCount[0]?.count ?? convRows.length,
      activeConversations,
      messages: totalMessages,
      totalRequests: usageRows.length,
      documents: docRows.length,
      storageBytes,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(4)),
    },
    documentStats: {
      total: docRows.length,
      storageBytes,
      indexedChunks,
      pending,
      processing,
      completed,
      failed,
    },
    byFeature: Array.from(byFeatureMap.entries()).map(([feature, tokens]) => ({ feature, tokens })),
    byModel: byModelDetailed.map((m) => ({ model: m.model, tokens: m.totalTokens })),
    byModelDetailed,
    byProviderDetailed,
    dailyUsage: Array.from(byDayMap.values()).sort((a, b) => a.day.localeCompare(b.day)).slice(-30),
    weeklyUsage: Array.from(byWeekMap.values()).sort((a, b) => a.week.localeCompare(b.week)).slice(-12),
    providers: getModelCatalog()
      .filter(
        (m) =>
          m.provider === 'gemini' ||
          m.provider === 'cohere' ||
          m.provider === 'openrouter' ||
          m.provider === 'groq' ||
          m.provider === 'ollama-cloud',
      )
      .map((m) => ({
        id: m.id,
        name: m.name,
        provider: m.provider,
        status: m.status,
      })),
  };
}

router.get('/analytics/overview', async (req: AuthRequest, res) => {
  try {
    const rawDays = Number(req.query.days ?? 30);
    const days = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30;
    const isAdminScope = req.query.scope === 'admin' && req.dbUser?.role === 'admin';
    const payload = await computeAnalyticsOverview({
      userId: isAdminScope ? null : req.dbUser!.id,
      days,
    });
    res.json({ ...payload, scope: isAdminScope ? 'admin' : 'personal' });
  } catch (error) {
    console.error('Analytics overview failed:', error);
    res.status(500).json({ error: 'Could not load analytics overview.' });
  }
});

router.get('/admin/overview', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const rawDays = Number(req.query.days ?? 30);
    const days = [7, 30, 90, 365].includes(rawDays) ? rawDays : 30;
    const payload = await computeAnalyticsOverview({ userId: null, days });
    res.json(payload);
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Could not load admin overview.' });
  }
});

router.get('/admin/users', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        plan: users.plan,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(200);
    res.json({ users: rows });
  } catch {
    res.status(500).json({ error: 'Could not load users.' });
  }
});

router.patch('/admin/users/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    const schema = z.object({
      role: z.enum(['admin', 'user']).optional(),
      plan: z.enum(['free', 'pro', 'enterprise']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user role or plan update.' });
      return;
    }

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.role !== undefined) updates.role = parsed.data.role;
    if (parsed.data.plan !== undefined) updates.plan = parsed.data.plan;

    const [updated] = await db
      .update(users)
      .set(updates)
      .where(eq(users.id, targetId))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    invalidateUserCache(updated.uid);
    await logAudit(req.dbUser!.id, 'admin.user.update', 'users', String(targetId), updates);
    res.json({ user: toSafeUser(updated) });
  } catch {
    res.status(500).json({ error: 'Could not update user.' });
  }
});

router.get('/admin/audit', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        resource: auditLogs.resource,
        resourceId: auditLogs.resourceId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        userEmail: users.email,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.userId, users.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);
    res.json({ logs: rows });
  } catch {
    res.status(500).json({ error: 'Could not load audit logs.' });
  }
});

export default router;
