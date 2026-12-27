import { eq, desc, and, sql, gte } from 'drizzle-orm';
import crypto from 'crypto';
import { db } from './index.ts';
import {
  users,
  auditLogs,
  usageRecords,
  agents,
  type AgentStepRecord,
} from './schema.ts';

const INITIAL_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tharunsk8307@gmail.com').toLowerCase();

export function toSafeUser(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    uid: user.uid,
    username: user.username ?? null,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    role: user.role,
    plan: user.plan,
    memoryEnabled: user.memoryEnabled,
    defaultModel: user.defaultModel,
    defaultThinkingLevel: user.defaultThinkingLevel,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

const USER_CACHE_TTL_MS = 30_000;
const LAST_LOGIN_UPDATE_INTERVAL_MS = 5 * 60_000;
const userCache = new Map<string, { user: typeof users.$inferSelect; expiresAt: number }>();

export function invalidateUserCache(uid?: string): void {
  if (uid) {
    userCache.delete(uid);
  } else {
    userCache.clear();
  }
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string,
  avatarUrl: string | null,
) {
  try {
    const now = Date.now();
    const cached = userCache.get(uid);
    if (
      cached &&
      cached.expiresAt > now &&
      cached.user.email === email &&
      (avatarUrl === null || cached.user.avatarUrl === avatarUrl)
    ) {
      return cached.user;
    }

    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing.length > 0) {
      const row = existing[0];
      const emailChanged = row.email !== email;
      const nameMissing = !row.displayName && Boolean(displayName);
      const avatarChanged = avatarUrl !== null && avatarUrl !== row.avatarUrl;
      const lastLoginMs = row.lastLoginAt ? new Date(row.lastLoginAt).getTime() : 0;
      const loginStale = now - lastLoginMs > LAST_LOGIN_UPDATE_INTERVAL_MS;

      if (!emailChanged && !nameMissing && !avatarChanged && !loginStale) {
        userCache.set(uid, { user: row, expiresAt: now + USER_CACHE_TTL_MS });
        return row;
      }

      const updated = await db
        .update(users)
        .set({
          email,
          displayName: row.displayName || displayName,
          avatarUrl: avatarUrl ?? row.avatarUrl,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.uid, uid))
        .returning();
      const fresh = updated[0] ?? row;
      userCache.set(uid, { user: fresh, expiresAt: now + USER_CACHE_TTL_MS });
      return fresh;
    }

    const totalUsersResult = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users);
    const isFirstUser = (totalUsersResult[0]?.count ?? 0) === 0;
    const isAdminEmail = email.toLowerCase() === INITIAL_ADMIN_EMAIL;
    const role = isAdminEmail || isFirstUser ? 'admin' : 'user';

    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        avatarUrl,
        role,
        plan: role === 'admin' ? 'enterprise' : 'free',
        lastLoginAt: new Date(),
      })
      .onConflictDoNothing({ target: users.uid })
      .returning();

    if (inserted[0]) {
      userCache.set(uid, { user: inserted[0], expiresAt: now + USER_CACHE_TTL_MS });
      void logAudit(inserted[0].id, 'user.login', 'users', String(inserted[0].id), {
        firstSignIn: true,
        role: inserted[0].role,
      });
      return inserted[0];
    }

    const [fallback] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (fallback) {
      userCache.set(uid, { user: fallback, expiresAt: now + USER_CACHE_TTL_MS });
    }
    return fallback;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize user account.', { cause: error });
  }
}

export async function logAudit(
  userId: number | null,
  action: string,
  resource: string,
  resourceId?: string,
  metadata: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      userId,
      action,
      resource,
      resourceId: resourceId ?? null,
      metadata,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const rates: Record<string, { in: number; out: number }> = {
    'gemini-helium': { in: 0.00015, out: 0.0006 },
    'gemini-3.5-flash-lite': { in: 0.00005, out: 0.0002 },
    'gemini-embedding-2': { in: 0.00002, out: 0 },
    'gemini-3.5-transcribe': { in: 0.0002, out: 0.0004 },
    'gemini-3.8-flash-lite-tts': { in: 0.0001, out: 0.0005 },
    'command-a-03-2025': { in: 0.0025, out: 0.01 },
    'command-r-plus-08-2024': { in: 0.0025, out: 0.01 },
    'command-r-08-2024': { in: 0.00015, out: 0.0006 },
    'command-r7b-12-2024': { in: 0.0000375, out: 0.00015 },
    'meta-llama/llama-3.3-70b-instruct': { in: 0.00012, out: 0.0003 },
    'qwen/qwen-2.5-coder-32b-instruct': { in: 0.00007, out: 0.00016 },
    'google/gemma-3-27b-it': { in: 0.0001, out: 0.0002 },
    'openai/gpt-oss-20b': { in: 0.0001, out: 0.0005 },
    'gemma4:31b': { in: 0.0001, out: 0.00025 },
    'kimi-k2.6': { in: 0.0003, out: 0.0009 },
    'glm-5.3': { in: 0.0002, out: 0.0006 },
    'nemotron-3-super': { in: 0.0002, out: 0.0005 },
  };
  const r = rates[model] ?? { in: 0.0001, out: 0.0004 };
  return Number(((inputTokens / 1000) * r.in + (outputTokens / 1000) * r.out).toFixed(6));
}

export async function recordUsage(
  userId: number,
  model: string,
  feature: string,
  inputTokens: number,
  outputTokens: number,
  provider = 'gemini',
  workspaceId: number | null = null,
) {
  try {
    await db.insert(usageRecords).values({
      userId,
      workspaceId: workspaceId ?? null,
      model,
      provider,
      feature,
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateCostUsd(model, inputTokens, outputTokens),
    });
  } catch (error) {
    console.error('Usage record insert failed:', error);
  }
}

export function generateInviteCode(): string {
  return crypto.randomBytes(5).toString('hex').toUpperCase();
}

export const BUILT_IN_AGENTS = [
  {
    slug: 'research-agent',
    name: 'Research Agent',
    role: 'Web & Multi-Source Analyst',
    description: 'Synthesizes current web sources and internal documents into cited executive briefings.',
    instructions:
      'You are the ByteAI Research Agent. Break complex questions into clear dimensions, gather evidence, cross-check multiple angles, highlight uncertainties, and produce structured, citation-grounded briefings with concrete takeaways.',
    model: 'gemini-helium',
    tools: ['google_search', 'rag_search'],
    requiresApproval: false,
  },
  {
    slug: 'coding-agent',
    name: 'Coding Agent',
    role: 'Principal Software Architect',
    description: 'Designs modular systems, debugs root causes, writes production code, and generates unit tests.',
    instructions:
      'You are the ByteAI Coding Agent. Provide clean, idiomatic, secure code with clear architectural rationale, edge-case analysis, and actionable verification steps.',
    model: 'gemini-helium',
    tools: ['code_review', 'test_gen'],
    requiresApproval: false,
  },
  {
    slug: 'data-analyst-agent',
    name: 'Data Analyst Agent',
    role: 'Quantitative Strategist',
    description: 'Interprets CSV/tabular metrics, identifies anomalies, and recommends visual storytelling.',
    instructions:
      'You are the ByteAI Data Analyst Agent. Focus on statistical rigor, explicit units, data quality checks, trend detection, and concrete business recommendations.',
    model: 'gemini-helium',
    tools: ['stats_engine', 'rag_search'],
    requiresApproval: false,
  },
  {
    slug: 'document-agent',
    name: 'Document Agent',
    role: 'Knowledge & Policy Specialist',
    description: 'Extracts clauses, compares documents, and answers policy questions strictly from uploaded sources.',
    instructions:
      'You are the ByteAI Document Agent. Ground every claim in the retrieved document passages, cite page/chunk references, and clearly state when a document lacks the requested information.',
    model: 'gemini-helium',
    tools: ['rag_search'],
    requiresApproval: false,
  },
  {
    slug: 'writing-agent',
    name: 'Writing Agent',
    role: 'Editorial & Comms Lead',
    description: 'Drafts crisp memos, product specs, RFCs, emails, and executive communications.',
    instructions:
      'You are the ByteAI Writing Agent. Favor concise, clear, authoritative prose with strong structure and zero fluff. Match the requested tone and audience.',
    model: 'gemini-helium',
    tools: ['memory_context'],
    requiresApproval: false,
  },
  {
    slug: 'education-agent',
    name: 'Education Agent',
    role: 'Adaptive Technical Tutor',
    description: 'Explains hard topics step by step using analogies, worked examples, and mastery quizzes.',
    instructions:
      'You are the ByteAI Education Agent. Teach progressively from intuition to formalism, ask clarifying questions when helpful, and include quick self-check exercises.',
    model: 'gemini-helium',
    tools: ['quiz_gen', 'memory_context'],
    requiresApproval: false,
  },
  {
    slug: 'meeting-agent',
    name: 'Meeting Agent',
    role: 'Operations Coordinator',
    description: 'Distills meeting transcripts into decisions, owners, deadlines, and risk registers.',
    instructions:
      'You are the ByteAI Meeting Agent. Separate concrete decisions from open questions and extract actionable tasks with clear owners and priorities.',
    model: 'gemini-helium',
    tools: ['rag_search'],
    requiresApproval: true,
  },
  {
    slug: 'productivity-agent',
    name: 'Productivity Agent',
    role: 'Workflow Planner',
    description: 'Breaks goals into milestone plans, checklists, and draft external messages requiring approval.',
    instructions:
      'You are the ByteAI Productivity Agent. Turn ambiguous objectives into realistic, time-sequenced execution plans. Flag external or irreversible actions for human approval before proceeding.',
    model: 'gemini-helium',
    tools: ['google_search', 'memory_context'],
    requiresApproval: true,
  },
];

let agentsSeeded = false;

export async function ensureBuiltInAgents() {
  if (agentsSeeded) return;
  try {
    for (const def of BUILT_IN_AGENTS) {
      await db
        .insert(agents)
        .values({
          slug: def.slug,
          name: def.name,
          role: def.role,
          description: def.description,
          instructions: def.instructions,
          model: def.model,
          tools: def.tools,
          isBuiltIn: true,
          requiresApproval: def.requiresApproval,
        })
        .onConflictDoNothing({ target: agents.slug });
    }
    agentsSeeded = true;
  } catch (error) {
    console.error('Built-in agents seed failed:', error);
  }
}

export async function getUsageSince(days: number) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return db
    .select()
    .from(usageRecords)
    .where(gte(usageRecords.createdAt, since))
    .orderBy(desc(usageRecords.createdAt));
}

export type { AgentStepRecord };
export { and, eq, desc };
