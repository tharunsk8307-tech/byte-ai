import type { NextFunction, Response } from 'express';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  conversations,
  quotaPolicies,
  rateLimitEvents,
  usageRecords,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';

export type PlanTier = 'free' | 'pro' | 'enterprise';
export type PolicyScopeType = 'plan' | 'user' | 'workspace';
export type LimitType = 'rpm' | 'daily_requests' | 'monthly_tokens' | 'monthly_cost';

export interface QuotaLimits {
  requestsPerMinute: number;
  dailyRequestLimit: number;
  monthlyTokenLimit: number;
  monthlyCostLimitUsd: number;
  enabled: boolean;
}

export interface EffectivePolicy extends QuotaLimits {
  source: 'user_override' | 'workspace_override' | 'plan_policy' | 'plan_default' | 'workspace_default';
  policyId: number | null;
  dailyResetAt: Date | null;
  monthlyResetAt: Date | null;
  notes: string;
}

export interface UsageSnapshot {
  rpmUsed: number;
  rpmRemaining: number;
  rpmResetAt: number; // Unix epoch seconds
  dailyRequests: number;
  monthlyRequests: number;
  monthlyTokens: number;
  monthlyCostUsd: number;
  dailyWindowStart: string;
  monthlyWindowStart: string;
}

export const DEFAULT_PLAN_LIMITS: Record<PlanTier, QuotaLimits> = {
  free: {
    requestsPerMinute: 20,
    dailyRequestLimit: 100,
    monthlyTokenLimit: 250_000,
    monthlyCostLimitUsd: 5,
    enabled: true,
  },
  pro: {
    requestsPerMinute: 60,
    dailyRequestLimit: 1_000,
    monthlyTokenLimit: 2_500_000,
    monthlyCostLimitUsd: 50,
    enabled: true,
  },
  enterprise: {
    requestsPerMinute: 120,
    dailyRequestLimit: 10_000,
    monthlyTokenLimit: 25_000_000,
    monthlyCostLimitUsd: 500,
    enabled: true,
  },
};

export const DEFAULT_WORKSPACE_LIMITS: QuotaLimits = {
  requestsPerMinute: 90,
  dailyRequestLimit: 2_500,
  monthlyTokenLimit: 10_000_000,
  monthlyCostLimitUsd: 150,
  enabled: true,
};

const RPM_WINDOW_MS = 60_000;
const POLICY_CACHE_TTL_MS = 20_000;
const MAX_RPM_BUCKETS = 20_000;

type PolicyRow = typeof quotaPolicies.$inferSelect;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const policyCache = new Map<string, CacheEntry<PolicyRow | null>>();
const rpmBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneRpmBuckets(now: number): void {
  for (const [k, v] of rpmBuckets) {
    if (now > v.resetAt) {
      rpmBuckets.delete(k);
    }
  }
}

setInterval(() => pruneRpmBuckets(Date.now()), 60_000).unref();

export function invalidateQuotaCache(scopeKey?: string): void {
  if (scopeKey) {
    policyCache.delete(scopeKey);
    return;
  }
  policyCache.clear();
}

export function clearRpmBucket(scopeType: 'user' | 'workspace', scopeId: number): void {
  rpmBuckets.delete(`${scopeType}:${scopeId}`);
}

export function normalizePlan(plan: string | null | undefined): PlanTier {
  if (plan === 'pro' || plan === 'enterprise') return plan;
  return 'free';
}

export function getUtcDayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function getUtcMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function getEffectiveWindowStart(periodStart: Date, resetAt: Date | null): Date {
  if (resetAt && resetAt.getTime() > periodStart.getTime()) {
    return resetAt;
  }
  return periodStart;
}

function rowToEffectivePolicy(
  row: PolicyRow,
  source: EffectivePolicy['source'],
): EffectivePolicy {
  return {
    requestsPerMinute: row.requestsPerMinute,
    dailyRequestLimit: row.dailyRequestLimit,
    monthlyTokenLimit: row.monthlyTokenLimit,
    monthlyCostLimitUsd: row.monthlyCostLimitUsd,
    enabled: row.enabled,
    source,
    policyId: row.id,
    dailyResetAt: row.dailyResetAt ?? null,
    monthlyResetAt: row.monthlyResetAt ?? null,
    notes: row.notes ?? '',
  };
}

async function getPolicyByKey(scopeKey: string): Promise<PolicyRow | null> {
  const now = Date.now();
  const cached = policyCache.get(scopeKey);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const [row] = await db
    .select()
    .from(quotaPolicies)
    .where(eq(quotaPolicies.scopeKey, scopeKey))
    .limit(1);
  const value = row ?? null;
  policyCache.set(scopeKey, { value, expiresAt: now + POLICY_CACHE_TTL_MS });
  return value;
}

export async function getEffectiveUserPolicy(userId: number, planRaw: string): Promise<EffectivePolicy> {
  const plan = normalizePlan(planRaw);
  const userPolicy = await getPolicyByKey(`user:${userId}`);
  if (userPolicy) {
    return rowToEffectivePolicy(userPolicy, 'user_override');
  }
  const planPolicy = await getPolicyByKey(`plan:${plan}`);
  if (planPolicy) {
    return rowToEffectivePolicy(planPolicy, 'plan_policy');
  }
  return {
    ...DEFAULT_PLAN_LIMITS[plan],
    source: 'plan_default',
    policyId: null,
    dailyResetAt: null,
    monthlyResetAt: null,
    notes: '',
  };
}

export async function getEffectiveWorkspacePolicy(
  workspaceId: number,
  ownerPlanRaw?: string | null,
): Promise<EffectivePolicy> {
  const wsPolicy = await getPolicyByKey(`workspace:${workspaceId}`);
  if (wsPolicy) {
    return rowToEffectivePolicy(wsPolicy, 'workspace_override');
  }
  if (ownerPlanRaw === 'enterprise') {
    const planPolicy = await getPolicyByKey('plan:enterprise');
    if (planPolicy) {
      return rowToEffectivePolicy(planPolicy, 'plan_policy');
    }
    return {
      ...DEFAULT_PLAN_LIMITS.enterprise,
      source: 'workspace_default',
      policyId: null,
      dailyResetAt: null,
      monthlyResetAt: null,
      notes: '',
    };
  }
  return {
    ...DEFAULT_WORKSPACE_LIMITS,
    source: 'workspace_default',
    policyId: null,
    dailyResetAt: null,
    monthlyResetAt: null,
    notes: '',
  };
}

export function peekRpmState(
  scopeType: 'user' | 'workspace',
  scopeId: number,
  limit: number,
): { used: number; remaining: number; resetEpoch: number; resetAtMs: number } {
  const now = Date.now();
  const key = `${scopeType}:${scopeId}`;
  const bucket = rpmBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    const resetAtMs = now + RPM_WINDOW_MS;
    return {
      used: 0,
      remaining: Math.max(0, limit),
      resetEpoch: Math.ceil(resetAtMs / 1000),
      resetAtMs,
    };
  }
  return {
    used: bucket.count,
    remaining: Math.max(0, limit - bucket.count),
    resetEpoch: Math.ceil(bucket.resetAt / 1000),
    resetAtMs: bucket.resetAt,
  };
}

function consumeRpmSlot(
  scopeType: 'user' | 'workspace',
  scopeId: number,
  limit: number,
): { allowed: boolean; used: number; remaining: number; resetEpoch: number; retryAfterSeconds: number } {
  const now = Date.now();
  if (rpmBuckets.size >= MAX_RPM_BUCKETS) {
    pruneRpmBuckets(now);
  }
  const key = `${scopeType}:${scopeId}`;
  const existing = rpmBuckets.get(key);
  if (!existing || now > existing.resetAt) {
    const resetAt = now + RPM_WINDOW_MS;
    if (limit <= 0) {
      return {
        allowed: false,
        used: 0,
        remaining: 0,
        resetEpoch: Math.ceil(resetAt / 1000),
        retryAfterSeconds: 60,
      };
    }
    rpmBuckets.set(key, { count: 1, resetAt });
    return {
      allowed: true,
      used: 1,
      remaining: Math.max(0, limit - 1),
      resetEpoch: Math.ceil(resetAt / 1000),
      retryAfterSeconds: 0,
    };
  }
  const resetEpoch = Math.ceil(existing.resetAt / 1000);
  if (existing.count >= limit) {
    return {
      allowed: false,
      used: existing.count,
      remaining: 0,
      resetEpoch,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return {
    allowed: true,
    used: existing.count,
    remaining: Math.max(0, limit - existing.count),
    resetEpoch,
    retryAfterSeconds: 0,
  };
}

export async function getUsageSnapshot(
  scopeType: 'user' | 'workspace',
  scopeId: number,
  policy: EffectivePolicy,
): Promise<UsageSnapshot> {
  const now = new Date();
  const dailyWindowStart = getEffectiveWindowStart(getUtcDayStart(now), policy.dailyResetAt);
  const monthlyWindowStart = getEffectiveWindowStart(getUtcMonthStart(now), policy.monthlyResetAt);

  const scopeCondition =
    scopeType === 'user'
      ? eq(usageRecords.userId, scopeId)
      : eq(usageRecords.workspaceId, scopeId);

  const [[dailyAgg], [monthlyAgg]] = await Promise.all([
    db
      .select({
        requests: sql<number>`count(*)::int`,
      })
      .from(usageRecords)
      .where(and(scopeCondition, gte(usageRecords.createdAt, dailyWindowStart))),
    db
      .select({
        requests: sql<number>`count(*)::int`,
        tokens: sql<number>`coalesce(sum(${usageRecords.inputTokens} + ${usageRecords.outputTokens}), 0)::bigint`,
        costUsd: sql<number>`coalesce(sum(${usageRecords.estimatedCostUsd}), 0)::double precision`,
      })
      .from(usageRecords)
      .where(and(scopeCondition, gte(usageRecords.createdAt, monthlyWindowStart))),
  ]);

  const rpm = peekRpmState(scopeType, scopeId, policy.requestsPerMinute);

  return {
    rpmUsed: rpm.used,
    rpmRemaining: rpm.remaining,
    rpmResetAt: rpm.resetEpoch,
    dailyRequests: Number(dailyAgg?.requests ?? 0),
    monthlyRequests: Number(monthlyAgg?.requests ?? 0),
    monthlyTokens: Number(monthlyAgg?.tokens ?? 0),
    monthlyCostUsd: Number(Number(monthlyAgg?.costUsd ?? 0).toFixed(6)),
    dailyWindowStart: dailyWindowStart.toISOString(),
    monthlyWindowStart: monthlyWindowStart.toISOString(),
  };
}

export async function batchGetUsageByScope(
  scopeType: 'user' | 'workspace',
  ids: number[],
  policyMap: Map<number, EffectivePolicy>,
): Promise<Map<number, UsageSnapshot>> {
  const result = new Map<number, UsageSnapshot>();
  if (ids.length === 0) return result;

  const now = new Date();
  const baseDayStart = getUtcDayStart(now);
  const baseMonthStart = getUtcMonthStart(now);

  // Use each entity's own reset marker if present; fast batch path for default windows
  const customResetIds: number[] = [];
  const standardIds: number[] = [];
  for (const id of ids) {
    const p = policyMap.get(id);
    if (
      (p?.dailyResetAt && p.dailyResetAt.getTime() > baseDayStart.getTime()) ||
      (p?.monthlyResetAt && p.monthlyResetAt.getTime() > baseMonthStart.getTime())
    ) {
      customResetIds.push(id);
    } else {
      standardIds.push(id);
    }
  }

  if (standardIds.length > 0) {
    const scopeCol = scopeType === 'user' ? usageRecords.userId : usageRecords.workspaceId;
    const [dailyRows, monthlyRows] = await Promise.all([
      db
        .select({
          scopeId: scopeCol,
          requests: sql<number>`count(*)::int`,
        })
        .from(usageRecords)
        .where(and(inArray(scopeCol, standardIds), gte(usageRecords.createdAt, baseDayStart)))
        .groupBy(scopeCol),
      db
        .select({
          scopeId: scopeCol,
          requests: sql<number>`count(*)::int`,
          tokens: sql<number>`coalesce(sum(${usageRecords.inputTokens} + ${usageRecords.outputTokens}), 0)::bigint`,
          costUsd: sql<number>`coalesce(sum(${usageRecords.estimatedCostUsd}), 0)::double precision`,
        })
        .from(usageRecords)
        .where(and(inArray(scopeCol, standardIds), gte(usageRecords.createdAt, baseMonthStart)))
        .groupBy(scopeCol),
    ]);

    const dailyMap = new Map<number, number>();
    for (const r of dailyRows) {
      if (r.scopeId !== null) dailyMap.set(r.scopeId, Number(r.requests ?? 0));
    }
    const monthlyMap = new Map<number, { requests: number; tokens: number; costUsd: number }>();
    for (const r of monthlyRows) {
      if (r.scopeId !== null) {
        monthlyMap.set(r.scopeId, {
          requests: Number(r.requests ?? 0),
          tokens: Number(r.tokens ?? 0),
          costUsd: Number(Number(r.costUsd ?? 0).toFixed(6)),
        });
      }
    }

    for (const id of standardIds) {
      const p = policyMap.get(id)!;
      const rpm = peekRpmState(scopeType, id, p.requestsPerMinute);
      const m = monthlyMap.get(id) ?? { requests: 0, tokens: 0, costUsd: 0 };
      result.set(id, {
        rpmUsed: rpm.used,
        rpmRemaining: rpm.remaining,
        rpmResetAt: rpm.resetEpoch,
        dailyRequests: dailyMap.get(id) ?? 0,
        monthlyRequests: m.requests,
        monthlyTokens: m.tokens,
        monthlyCostUsd: m.costUsd,
        dailyWindowStart: baseDayStart.toISOString(),
        monthlyWindowStart: baseMonthStart.toISOString(),
      });
    }
  }

  for (const id of customResetIds) {
    const p = policyMap.get(id)!;
    result.set(id, await getUsageSnapshot(scopeType, id, p));
  }

  return result;
}

export function computeUtilization(usage: UsageSnapshot, policy: EffectivePolicy) {
  const pct = (used: number, limit: number) =>
    limit <= 0 ? (used > 0 ? 100 : 0) : Number(Math.min(100, (used / limit) * 100).toFixed(1));
  return {
    rpmPct: pct(usage.rpmUsed, policy.requestsPerMinute),
    dailyRequestsPct: pct(usage.dailyRequests, policy.dailyRequestLimit),
    monthlyTokensPct: pct(usage.monthlyTokens, policy.monthlyTokenLimit),
    monthlyCostPct: pct(usage.monthlyCostUsd, policy.monthlyCostLimitUsd),
  };
}

async function recordRateLimitEvent(params: {
  scopeType: 'user' | 'workspace';
  scopeId: number;
  userId: number;
  workspaceId: number | null;
  route: string;
  limitType: LimitType;
  limitValue: number;
  usedValue: number;
}): Promise<void> {
  try {
    await db.insert(rateLimitEvents).values({
      scopeType: params.scopeType,
      scopeId: params.scopeId,
      userId: params.userId,
      workspaceId: params.workspaceId,
      route: params.route.slice(0, 120),
      limitType: params.limitType,
      limitValue: params.limitValue,
      usedValue: params.usedValue,
    });
  } catch (error) {
    console.error('Rate limit event insert failed:', error);
  }
}

function parsePositiveInt(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

function getSecondsUntilUtcMidnight(): number {
  const now = new Date();
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

function getSecondsUntilNextUtcMonth(): number {
  const now = new Date();
  const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(60, Math.ceil((nextMonth - now.getTime()) / 1000));
}

export async function isWorkspaceMember(userId: number, workspaceId: number): Promise<boolean> {
  const [ws] = await db
    .select({ id: workspaces.id, ownerId: workspaces.ownerId })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  if (!ws) return false;
  if (ws.ownerId === userId) return true;
  const [member] = await db
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId)))
    .limit(1);
  return Boolean(member);
}

interface QuotaCheckFailure {
  scopeType: 'user' | 'workspace';
  scopeId: number;
  limitType: LimitType;
  limit: number;
  used: number;
  retryAfterSeconds: number;
  message: string;
}

async function checkPersistentQuotas(
  scopeType: 'user' | 'workspace',
  scopeId: number,
  policy: EffectivePolicy,
): Promise<QuotaCheckFailure | null> {
  if (!policy.enabled) return null;
  const snapshot = await getUsageSnapshot(scopeType, scopeId, policy);
  const label = scopeType === 'workspace' ? 'Workspace' : 'Account';

  if (snapshot.dailyRequests >= policy.dailyRequestLimit) {
    return {
      scopeType,
      scopeId,
      limitType: 'daily_requests',
      limit: policy.dailyRequestLimit,
      used: snapshot.dailyRequests,
      retryAfterSeconds: getSecondsUntilUtcMidnight(),
      message: `${label} daily request quota exceeded (${snapshot.dailyRequests}/${policy.dailyRequestLimit}).`,
    };
  }
  if (snapshot.monthlyTokens >= policy.monthlyTokenLimit) {
    return {
      scopeType,
      scopeId,
      limitType: 'monthly_tokens',
      limit: policy.monthlyTokenLimit,
      used: snapshot.monthlyTokens,
      retryAfterSeconds: getSecondsUntilNextUtcMonth(),
      message: `${label} monthly token quota exceeded (${snapshot.monthlyTokens}/${policy.monthlyTokenLimit}).`,
    };
  }
  if (snapshot.monthlyCostUsd >= policy.monthlyCostLimitUsd) {
    return {
      scopeType,
      scopeId,
      limitType: 'monthly_cost',
      limit: policy.monthlyCostLimitUsd,
      used: snapshot.monthlyCostUsd,
      retryAfterSeconds: getSecondsUntilNextUtcMonth(),
      message: `${label} monthly spending quota exceeded ($${snapshot.monthlyCostUsd.toFixed(2)}/$${policy.monthlyCostLimitUsd.toFixed(2)}).`,
    };
  }
  return null;
}

function sendQuotaRejection(res: Response, failure: QuotaCheckFailure): void {
  res.setHeader('X-RateLimit-Scope', failure.scopeType);
  res.setHeader('X-RateLimit-Limit', String(failure.limit));
  res.setHeader('X-RateLimit-Remaining', '0');
  res.setHeader('Retry-After', String(failure.retryAfterSeconds));
  res.status(429).json({
    error: failure.message,
    scope: failure.scopeType,
    limitType: failure.limitType,
    limit: failure.limit,
    used: failure.used,
    retryAfterSeconds: failure.retryAfterSeconds,
  });
}

export async function getWorkspaceOwnerPlan(workspaceId: number): Promise<string | null> {
  const [row] = await db
    .select({ plan: users.plan })
    .from(workspaces)
    .innerJoin(users, eq(workspaces.ownerId, users.id))
    .where(eq(workspaces.id, workspaceId))
    .limit(1);
  return row?.plan ?? null;
}

export function enforceRateLimitAndQuota(options: { feature?: string } = {}) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = req.dbUser;
    if (!user) {
      res.status(401).json({ error: 'Unauthorized: Missing user session.' });
      return;
    }

    const routeLabel = options.feature ? `${req.method} ${req.baseUrl}${req.path} [${options.feature}]` : `${req.method} ${req.baseUrl}${req.path}`;

    try {
      // 1. Resolve and verify workspace context (never trust arbitrary cross-tenant IDs)
      const explicitWsRaw =
        req.headers['x-workspace-id'] ??
        (req.body && typeof req.body === 'object' ? (req.body as { workspaceId?: unknown }).workspaceId : undefined) ??
        req.query.workspaceId;

      let workspaceId: number | null = null;
      if (explicitWsRaw !== undefined && explicitWsRaw !== null && explicitWsRaw !== '') {
        const parsedWs = parsePositiveInt(explicitWsRaw);
        if (!parsedWs) {
          res.status(400).json({ error: 'Invalid workspaceId parameter.' });
          return;
        }
        const member = await isWorkspaceMember(user.id, parsedWs);
        if (!member) {
          res.status(403).json({ error: 'Forbidden: You do not belong to the requested workspace.' });
          return;
        }
        workspaceId = parsedWs;
      } else if (
        req.body &&
        typeof req.body === 'object' &&
        (req.body as { conversationId?: unknown }).conversationId !== undefined
      ) {
        const convId = parsePositiveInt((req.body as { conversationId?: unknown }).conversationId);
        if (convId) {
          const [conv] = await db
            .select({ workspaceId: conversations.workspaceId, userId: conversations.userId })
            .from(conversations)
            .where(eq(conversations.id, convId))
            .limit(1);
          if (conv && conv.userId === user.id && conv.workspaceId) {
            const member = await isWorkspaceMember(user.id, conv.workspaceId);
            if (member) workspaceId = conv.workspaceId;
          }
        }
      }

      req.resolvedWorkspaceId = workspaceId;

      // 2. Load effective policies for user and (optional) workspace
      const userPolicy = await getEffectiveUserPolicy(user.id, user.plan);
      const wsPolicy = workspaceId
        ? await getEffectiveWorkspacePolicy(workspaceId, await getWorkspaceOwnerPlan(workspaceId))
        : null;

      // 3. Check persistent DB quotas BEFORE consuming an RPM slot
      const userQuotaFailure = await checkPersistentQuotas('user', user.id, userPolicy);
      if (userQuotaFailure) {
        void recordRateLimitEvent({
          scopeType: 'user',
          scopeId: user.id,
          userId: user.id,
          workspaceId,
          route: routeLabel,
          limitType: userQuotaFailure.limitType,
          limitValue: userQuotaFailure.limit,
          usedValue: userQuotaFailure.used,
        });
        sendQuotaRejection(res, userQuotaFailure);
        return;
      }

      if (workspaceId && wsPolicy) {
        const wsQuotaFailure = await checkPersistentQuotas('workspace', workspaceId, wsPolicy);
        if (wsQuotaFailure) {
          void recordRateLimitEvent({
            scopeType: 'workspace',
            scopeId: workspaceId,
            userId: user.id,
            workspaceId,
            route: routeLabel,
            limitType: wsQuotaFailure.limitType,
            limitValue: wsQuotaFailure.limit,
            usedValue: wsQuotaFailure.used,
          });
          sendQuotaRejection(res, wsQuotaFailure);
          return;
        }
      }

      // 4. Peek both RPM buckets before mutating so a workspace rejection never burns user RPM
      if (userPolicy.enabled) {
        const userPeek = peekRpmState('user', user.id, userPolicy.requestsPerMinute);
        if (userPeek.used >= userPolicy.requestsPerMinute) {
          const retryAfter = Math.max(1, Math.ceil((userPeek.resetAtMs - Date.now()) / 1000));
          res.setHeader('X-RateLimit-Reset', String(userPeek.resetEpoch));
          void recordRateLimitEvent({
            scopeType: 'user',
            scopeId: user.id,
            userId: user.id,
            workspaceId,
            route: routeLabel,
            limitType: 'rpm',
            limitValue: userPolicy.requestsPerMinute,
            usedValue: userPeek.used,
          });
          sendQuotaRejection(res, {
            scopeType: 'user',
            scopeId: user.id,
            limitType: 'rpm',
            limit: userPolicy.requestsPerMinute,
            used: userPeek.used,
            retryAfterSeconds: retryAfter,
            message: `Account rate limit exceeded (${userPolicy.requestsPerMinute} requests/min). Please retry shortly.`,
          });
          return;
        }
      }

      if (workspaceId && wsPolicy && wsPolicy.enabled) {
        const wsPeek = peekRpmState('workspace', workspaceId, wsPolicy.requestsPerMinute);
        if (wsPeek.used >= wsPolicy.requestsPerMinute) {
          const retryAfter = Math.max(1, Math.ceil((wsPeek.resetAtMs - Date.now()) / 1000));
          res.setHeader('X-RateLimit-Reset', String(wsPeek.resetEpoch));
          void recordRateLimitEvent({
            scopeType: 'workspace',
            scopeId: workspaceId,
            userId: user.id,
            workspaceId,
            route: routeLabel,
            limitType: 'rpm',
            limitValue: wsPolicy.requestsPerMinute,
            usedValue: wsPeek.used,
          });
          sendQuotaRejection(res, {
            scopeType: 'workspace',
            scopeId: workspaceId,
            limitType: 'rpm',
            limit: wsPolicy.requestsPerMinute,
            used: wsPeek.used,
            retryAfterSeconds: retryAfter,
            message: `Workspace rate limit exceeded (${wsPolicy.requestsPerMinute} requests/min). Please retry shortly.`,
          });
          return;
        }
      }

      // 5. Consume RPM slots and attach standard headers
      if (userPolicy.enabled) {
        const consumed = consumeRpmSlot('user', user.id, userPolicy.requestsPerMinute);
        if (!consumed.allowed) {
          sendQuotaRejection(res, {
            scopeType: 'user',
            scopeId: user.id,
            limitType: 'rpm',
            limit: userPolicy.requestsPerMinute,
            used: consumed.used,
            retryAfterSeconds: consumed.retryAfterSeconds,
            message: `Account rate limit exceeded (${userPolicy.requestsPerMinute} requests/min). Please retry shortly.`,
          });
          return;
        }
        res.setHeader('X-RateLimit-Scope', 'user');
        res.setHeader('X-RateLimit-Limit', String(userPolicy.requestsPerMinute));
        res.setHeader('X-RateLimit-Remaining', String(consumed.remaining));
        res.setHeader('X-RateLimit-Reset', String(consumed.resetEpoch));
      }

      if (workspaceId && wsPolicy && wsPolicy.enabled) {
        const consumedWs = consumeRpmSlot('workspace', workspaceId, wsPolicy.requestsPerMinute);
        if (!consumedWs.allowed) {
          sendQuotaRejection(res, {
            scopeType: 'workspace',
            scopeId: workspaceId,
            limitType: 'rpm',
            limit: wsPolicy.requestsPerMinute,
            used: consumedWs.used,
            retryAfterSeconds: consumedWs.retryAfterSeconds,
            message: `Workspace rate limit exceeded (${wsPolicy.requestsPerMinute} requests/min). Please retry shortly.`,
          });
          return;
        }
        res.setHeader('X-RateLimit-Workspace-Limit', String(wsPolicy.requestsPerMinute));
        res.setHeader('X-RateLimit-Workspace-Remaining', String(consumedWs.remaining));
        res.setHeader('X-RateLimit-Workspace-Reset', String(consumedWs.resetEpoch));
      }

      next();
    } catch (error) {
      console.error('Quota enforcement error:', error);
      res.status(500).json({ error: 'Unable to validate API quota at this time.' });
    }
  };
}

export async function getRecentThrottleCounts(
  scopeType: 'user' | 'workspace',
  ids: number[],
  hours = 24,
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (ids.length === 0) return counts;
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);
  const rows = await db
    .select({
      scopeId: rateLimitEvents.scopeId,
      count: sql<number>`count(*)::int`,
    })
    .from(rateLimitEvents)
    .where(
      and(
        eq(rateLimitEvents.scopeType, scopeType),
        inArray(rateLimitEvents.scopeId, ids),
        gte(rateLimitEvents.createdAt, since),
      ),
    )
    .groupBy(rateLimitEvents.scopeId);

  for (const r of rows) {
    counts.set(r.scopeId, Number(r.count ?? 0));
  }
  return counts;
}

export async function getUserWorkspaceQuotaSummaries(userId: number) {
  const owned = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      ownerId: workspaces.ownerId,
      ownerPlan: users.plan,
    })
    .from(workspaces)
    .innerJoin(users, eq(workspaces.ownerId, users.id))
    .where(eq(workspaces.ownerId, userId));

  const memberRows = await db
    .select({
      id: workspaces.id,
      name: workspaces.name,
      ownerId: workspaces.ownerId,
      ownerPlan: users.plan,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .innerJoin(users, eq(workspaces.ownerId, users.id))
    .where(eq(workspaceMembers.userId, userId));

  const wsMap = new Map<number, { id: number; name: string; ownerId: number; ownerPlan: string }>();
  for (const w of [...owned, ...memberRows]) {
    wsMap.set(w.id, w);
  }
  const wsList = Array.from(wsMap.values());
  if (wsList.length === 0) return [];

  const wsIds = wsList.map((w) => w.id);
  const policyMap = new Map<number, EffectivePolicy>();
  await Promise.all(
    wsList.map(async (w) => {
      policyMap.set(w.id, await getEffectiveWorkspacePolicy(w.id, w.ownerPlan));
    }),
  );

  const usageMap = await batchGetUsageByScope('workspace', wsIds, policyMap);
  return wsList.map((w) => {
    const policy = policyMap.get(w.id)!;
    const usage = usageMap.get(w.id)!;
    return {
      workspaceId: w.id,
      workspaceName: w.name,
      isOwner: w.ownerId === userId,
      policy,
      usage,
      utilization: computeUtilization(usage, policy),
    };
  });
}

export async function listRecentRateLimitEvents(filters: {
  scopeType?: 'user' | 'workspace';
  userId?: number;
  workspaceId?: number;
  limitType?: LimitType;
  days: number;
  limit: number;
}) {
  const conditions = [gte(rateLimitEvents.createdAt, new Date(Date.now() - filters.days * 86_400_000))];
  if (filters.scopeType) conditions.push(eq(rateLimitEvents.scopeType, filters.scopeType));
  if (filters.userId) conditions.push(eq(rateLimitEvents.userId, filters.userId));
  if (filters.workspaceId) conditions.push(eq(rateLimitEvents.workspaceId, filters.workspaceId));
  if (filters.limitType) conditions.push(eq(rateLimitEvents.limitType, filters.limitType));

  return db
    .select({
      id: rateLimitEvents.id,
      scopeType: rateLimitEvents.scopeType,
      scopeId: rateLimitEvents.scopeId,
      userId: rateLimitEvents.userId,
      userEmail: users.email,
      workspaceId: rateLimitEvents.workspaceId,
      workspaceName: workspaces.name,
      route: rateLimitEvents.route,
      limitType: rateLimitEvents.limitType,
      limitValue: rateLimitEvents.limitValue,
      usedValue: rateLimitEvents.usedValue,
      createdAt: rateLimitEvents.createdAt,
    })
    .from(rateLimitEvents)
    .leftJoin(users, eq(rateLimitEvents.userId, users.id))
    .leftJoin(workspaces, eq(rateLimitEvents.workspaceId, workspaces.id))
    .where(and(...conditions))
    .orderBy(desc(rateLimitEvents.createdAt))
    .limit(filters.limit);
}
