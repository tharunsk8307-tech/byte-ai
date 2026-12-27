import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  quotaPolicies,
  users,
  workspaceMembers,
  workspaces,
} from '../../db/schema.ts';
import { logAudit } from '../../db/queries.ts';
import { requireAdmin, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  batchGetUsageByScope,
  clearRpmBucket,
  computeUtilization,
  DEFAULT_PLAN_LIMITS,
  DEFAULT_WORKSPACE_LIMITS,
  getEffectiveUserPolicy,
  getEffectiveWorkspacePolicy,
  getRecentThrottleCounts,
  getUsageSnapshot,
  getUserWorkspaceQuotaSummaries,
  invalidateQuotaCache,
  listRecentRateLimitEvents,
  normalizePlan,
  type EffectivePolicy,
} from '../quotas.ts';

const router = Router();
router.use(requireAuth);

const policyUpsertSchema = z
  .object({
    scopeType: z.enum(['plan', 'user', 'workspace']),
    plan: z.enum(['free', 'pro', 'enterprise']).optional(),
    userId: z.number().int().positive().max(2_147_483_647).optional(),
    workspaceId: z.number().int().positive().max(2_147_483_647).optional(),
    requestsPerMinute: z.number().int().min(1).max(100_000),
    dailyRequestLimit: z.number().int().min(1).max(10_000_000),
    monthlyTokenLimit: z.number().int().min(1).max(2_000_000_000),
    monthlyCostLimitUsd: z.number().finite().min(0.01).max(1_000_000),
    enabled: z.boolean().default(true),
    notes: z.string().trim().max(500).default(''),
  })
  .superRefine((val, ctx) => {
    if (val.scopeType === 'plan' && !val.plan) {
      ctx.addIssue({ code: 'custom', message: 'plan is required when scopeType is "plan".', path: ['plan'] });
    }
    if (val.scopeType === 'user' && !val.userId) {
      ctx.addIssue({ code: 'custom', message: 'userId is required when scopeType is "user".', path: ['userId'] });
    }
    if (val.scopeType === 'workspace' && !val.workspaceId) {
      ctx.addIssue({
        code: 'custom',
        message: 'workspaceId is required when scopeType is "workspace".',
        path: ['workspaceId'],
      });
    }
  });

const resetSchema = z.object({
  scopeType: z.enum(['user', 'workspace']),
  targetId: z.number().int().positive().max(2_147_483_647),
  window: z.enum(['rpm', 'daily', 'monthly', 'all']).default('all'),
  reason: z.string().trim().max(300).optional(),
});

function parseBoundedInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

// Authenticated self-service endpoint: users can inspect only their own quotas & member workspaces
router.get('/quotas/me', async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const policy = await getEffectiveUserPolicy(user.id, user.plan);
    const [usage, wsSummaries] = await Promise.all([
      getUsageSnapshot('user', user.id, policy),
      getUserWorkspaceQuotaSummaries(user.id),
    ]);

    res.json({
      user: {
        id: user.id,
        email: user.email,
        plan: normalizePlan(user.plan),
        policy,
        usage,
        utilization: computeUtilization(usage, policy),
      },
      workspaces: wsSummaries,
    });
  } catch (error) {
    console.error('Failed to load self quota summary:', error);
    res.status(500).json({ error: 'Could not load usage quota summary.' });
  }
});

// Admin: list plan defaults and all configured DB policy overrides
router.get('/admin/quotas/policies', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const scopeFilter = req.query.scopeType;
    const validScope =
      scopeFilter === 'plan' || scopeFilter === 'user' || scopeFilter === 'workspace'
        ? scopeFilter
        : null;

    const rows = await db
      .select({
        id: quotaPolicies.id,
        scopeType: quotaPolicies.scopeType,
        scopeKey: quotaPolicies.scopeKey,
        userId: quotaPolicies.userId,
        userEmail: users.email,
        workspaceId: quotaPolicies.workspaceId,
        workspaceName: workspaces.name,
        requestsPerMinute: quotaPolicies.requestsPerMinute,
        dailyRequestLimit: quotaPolicies.dailyRequestLimit,
        monthlyTokenLimit: quotaPolicies.monthlyTokenLimit,
        monthlyCostLimitUsd: quotaPolicies.monthlyCostLimitUsd,
        enabled: quotaPolicies.enabled,
        dailyResetAt: quotaPolicies.dailyResetAt,
        monthlyResetAt: quotaPolicies.monthlyResetAt,
        notes: quotaPolicies.notes,
        updatedBy: quotaPolicies.updatedBy,
        updatedAt: quotaPolicies.updatedAt,
      })
      .from(quotaPolicies)
      .leftJoin(users, eq(quotaPolicies.userId, users.id))
      .leftJoin(workspaces, eq(quotaPolicies.workspaceId, workspaces.id))
      .where(validScope ? eq(quotaPolicies.scopeType, validScope) : undefined)
      .orderBy(desc(quotaPolicies.updatedAt))
      .limit(500);

    res.json({
      defaults: {
        plans: DEFAULT_PLAN_LIMITS,
        workspace: DEFAULT_WORKSPACE_LIMITS,
      },
      policies: rows,
    });
  } catch (error) {
    console.error('Failed to list quota policies:', error);
    res.status(500).json({ error: 'Could not load quota policies.' });
  }
});

// Admin: create or update a quota/rate-limit policy for a plan, user, or workspace
router.put('/admin/quotas/policies', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const parsed = policyUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quota policy payload.' });
      return;
    }

    const data = parsed.data;
    let scopeKey = '';
    let userId: number | null = null;
    let workspaceId: number | null = null;

    if (data.scopeType === 'plan') {
      scopeKey = `plan:${data.plan!}`;
    } else if (data.scopeType === 'user') {
      const [exists] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, data.userId!))
        .limit(1);
      if (!exists) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }
      scopeKey = `user:${data.userId!}`;
      userId = data.userId!;
    } else {
      const [exists] = await db
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, data.workspaceId!))
        .limit(1);
      if (!exists) {
        res.status(404).json({ error: 'Target workspace not found.' });
        return;
      }
      scopeKey = `workspace:${data.workspaceId!}`;
      workspaceId = data.workspaceId!;
    }

    const now = new Date();
    const [saved] = await db
      .insert(quotaPolicies)
      .values({
        scopeType: data.scopeType,
        scopeKey,
        userId,
        workspaceId,
        requestsPerMinute: data.requestsPerMinute,
        dailyRequestLimit: data.dailyRequestLimit,
        monthlyTokenLimit: data.monthlyTokenLimit,
        monthlyCostLimitUsd: data.monthlyCostLimitUsd,
        enabled: data.enabled,
        notes: data.notes,
        updatedBy: req.dbUser!.id,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: quotaPolicies.scopeKey,
        set: {
          requestsPerMinute: data.requestsPerMinute,
          dailyRequestLimit: data.dailyRequestLimit,
          monthlyTokenLimit: data.monthlyTokenLimit,
          monthlyCostLimitUsd: data.monthlyCostLimitUsd,
          enabled: data.enabled,
          notes: data.notes,
          updatedBy: req.dbUser!.id,
          updatedAt: now,
        },
      })
      .returning();

    invalidateQuotaCache(scopeKey);
    await logAudit(req.dbUser!.id, 'admin.quota.upsert', 'quota_policies', String(saved.id), {
      scopeType: data.scopeType,
      scopeKey,
      requestsPerMinute: data.requestsPerMinute,
      dailyRequestLimit: data.dailyRequestLimit,
      monthlyTokenLimit: data.monthlyTokenLimit,
      monthlyCostLimitUsd: data.monthlyCostLimitUsd,
      enabled: data.enabled,
    });

    res.json({ policy: saved });
  } catch (error) {
    console.error('Failed to upsert quota policy:', error);
    res.status(500).json({ error: 'Could not save quota policy.' });
  }
});

// Admin: delete a policy override (reverts user/workspace/plan back to defaults)
router.delete('/admin/quotas/policies/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const policyId = parseBoundedInt(req.params.id, 0, 1, 2_147_483_647);
    if (!policyId) {
      res.status(400).json({ error: 'Invalid policy ID.' });
      return;
    }

    const [deleted] = await db
      .delete(quotaPolicies)
      .where(eq(quotaPolicies.id, policyId))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'Quota policy not found.' });
      return;
    }

    invalidateQuotaCache(deleted.scopeKey);
    await logAudit(req.dbUser!.id, 'admin.quota.delete', 'quota_policies', String(policyId), {
      scopeType: deleted.scopeType,
      scopeKey: deleted.scopeKey,
    });

    res.json({ deleted: true, id: policyId, scopeKey: deleted.scopeKey });
  } catch (error) {
    console.error('Failed to delete quota policy:', error);
    res.status(500).json({ error: 'Could not delete quota policy.' });
  }
});

// Admin: list per-user effective quotas, live usage, utilization %, and 24h throttle counts
router.get('/admin/quotas/users', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const limit = parseBoundedInt(req.query.limit, 50, 1, 200);
    const offset = parseBoundedInt(req.query.offset, 0, 0, 100_000);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const planFilter =
      req.query.plan === 'free' || req.query.plan === 'pro' || req.query.plan === 'enterprise'
        ? req.query.plan
        : null;

    const conditions = [];
    if (planFilter) conditions.push(eq(users.plan, planFilter));
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(or(ilike(users.email, pattern), ilike(users.displayName, pattern)));
    }

    const userRows = await db
      .select({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        plan: users.plan,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(users.id))
      .limit(limit)
      .offset(offset);

    const userIds = userRows.map((u) => u.id);
    const policyMap = new Map<number, EffectivePolicy>();
    await Promise.all(
      userRows.map(async (u) => {
        policyMap.set(u.id, await getEffectiveUserPolicy(u.id, u.plan));
      }),
    );

    const [usageMap, throttleMap, [countRow]] = await Promise.all([
      batchGetUsageByScope('user', userIds, policyMap),
      getRecentThrottleCounts('user', userIds, 24),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(users)
        .where(conditions.length > 0 ? and(...conditions) : undefined),
    ]);

    const items = userRows.map((u) => {
      const policy = policyMap.get(u.id)!;
      const usage = usageMap.get(u.id)!;
      return {
        userId: u.id,
        email: u.email,
        displayName: u.displayName,
        role: u.role,
        plan: normalizePlan(u.plan),
        lastLoginAt: u.lastLoginAt,
        policy,
        usage,
        utilization: computeUtilization(usage, policy),
        throttledLast24h: throttleMap.get(u.id) ?? 0,
      };
    });

    res.json({
      total: Number(countRow?.total ?? items.length),
      limit,
      offset,
      users: items,
    });
  } catch (error) {
    console.error('Failed to list user quotas:', error);
    res.status(500).json({ error: 'Could not load user usage quotas.' });
  }
});

// Admin: list per-workspace effective quotas, member counts, live usage, utilization %, and throttle counts
router.get('/admin/quotas/workspaces', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const limit = parseBoundedInt(req.query.limit, 50, 1, 200);
    const offset = parseBoundedInt(req.query.offset, 0, 0, 100_000);
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

    const whereClause = search ? ilike(workspaces.name, `%${search}%`) : undefined;

    const wsRows = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        ownerId: workspaces.ownerId,
        ownerEmail: users.email,
        ownerPlan: users.plan,
        createdAt: workspaces.createdAt,
      })
      .from(workspaces)
      .innerJoin(users, eq(workspaces.ownerId, users.id))
      .where(whereClause)
      .orderBy(desc(workspaces.id))
      .limit(limit)
      .offset(offset);

    const wsIds = wsRows.map((w) => w.id);
    const policyMap = new Map<number, EffectivePolicy>();
    await Promise.all(
      wsRows.map(async (w) => {
        policyMap.set(w.id, await getEffectiveWorkspacePolicy(w.id, w.ownerPlan));
      }),
    );

    const [usageMap, throttleMap, memberCountRows, [countRow]] = await Promise.all([
      batchGetUsageByScope('workspace', wsIds, policyMap),
      getRecentThrottleCounts('workspace', wsIds, 24),
      wsIds.length > 0
        ? db
            .select({
              workspaceId: workspaceMembers.workspaceId,
              count: sql<number>`count(*)::int`,
            })
            .from(workspaceMembers)
            .where(inArray(workspaceMembers.workspaceId, wsIds))
            .groupBy(workspaceMembers.workspaceId)
        : Promise.resolve([]),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(workspaces)
        .where(whereClause),
    ]);

    const memberCounts = new Map<number, number>();
    for (const r of memberCountRows) {
      memberCounts.set(r.workspaceId, Number(r.count ?? 0));
    }

    const items = wsRows.map((w) => {
      const policy = policyMap.get(w.id)!;
      const usage = usageMap.get(w.id)!;
      return {
        workspaceId: w.id,
        name: w.name,
        ownerId: w.ownerId,
        ownerEmail: w.ownerEmail,
        memberCount: Math.max(1, memberCounts.get(w.id) ?? 1),
        createdAt: w.createdAt,
        policy,
        usage,
        utilization: computeUtilization(usage, policy),
        throttledLast24h: throttleMap.get(w.id) ?? 0,
      };
    });

    res.json({
      total: Number(countRow?.total ?? items.length),
      limit,
      offset,
      workspaces: items,
    });
  } catch (error) {
    console.error('Failed to list workspace quotas:', error);
    res.status(500).json({ error: 'Could not load workspace usage quotas.' });
  }
});

// Admin: reset active RPM bucket and/or daily/monthly quota window without deleting historical usage logs
router.post('/admin/quotas/reset', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid quota reset payload.' });
      return;
    }

    const { scopeType, targetId, window, reason } = parsed.data;
    const now = new Date();
    const scopeKey = `${scopeType}:${targetId}`;

    let baseLimits = DEFAULT_WORKSPACE_LIMITS;
    if (scopeType === 'user') {
      const [userRow] = await db
        .select({ id: users.id, plan: users.plan })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!userRow) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }
      baseLimits = DEFAULT_PLAN_LIMITS[normalizePlan(userRow.plan)];
    } else {
      const [wsRow] = await db
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, targetId))
        .limit(1);
      if (!wsRow) {
        res.status(404).json({ error: 'Target workspace not found.' });
        return;
      }
    }

    if (window === 'rpm' || window === 'all') {
      clearRpmBucket(scopeType, targetId);
    }

    const resetDaily = window === 'daily' || window === 'all';
    const resetMonthly = window === 'monthly' || window === 'all';

    if (resetDaily || resetMonthly) {
      const [existing] = await db
        .select()
        .from(quotaPolicies)
        .where(eq(quotaPolicies.scopeKey, scopeKey))
        .limit(1);

      if (existing) {
        await db
          .update(quotaPolicies)
          .set({
            dailyResetAt: resetDaily ? now : existing.dailyResetAt,
            monthlyResetAt: resetMonthly ? now : existing.monthlyResetAt,
            updatedBy: req.dbUser!.id,
            updatedAt: now,
          })
          .where(eq(quotaPolicies.id, existing.id));
      } else {
        await db.insert(quotaPolicies).values({
          scopeType,
          scopeKey,
          userId: scopeType === 'user' ? targetId : null,
          workspaceId: scopeType === 'workspace' ? targetId : null,
          requestsPerMinute: baseLimits.requestsPerMinute,
          dailyRequestLimit: baseLimits.dailyRequestLimit,
          monthlyTokenLimit: baseLimits.monthlyTokenLimit,
          monthlyCostLimitUsd: baseLimits.monthlyCostLimitUsd,
          enabled: true,
          dailyResetAt: resetDaily ? now : null,
          monthlyResetAt: resetMonthly ? now : null,
          notes: reason ?? 'Quota window reset by admin',
          updatedBy: req.dbUser!.id,
          updatedAt: now,
        });
      }
      invalidateQuotaCache(scopeKey);
    }

    await logAudit(req.dbUser!.id, 'admin.quota.reset', 'quota_policies', scopeKey, {
      scopeType,
      targetId,
      window,
      reason: reason ?? null,
    });

    res.json({
      reset: true,
      scopeType,
      targetId,
      window,
      resetAt: now.toISOString(),
    });
  } catch (error) {
    console.error('Failed to reset quota:', error);
    res.status(500).json({ error: 'Could not reset quota counters.' });
  }
});

// Admin: inspect recent 429 rate-limit and quota rejection events
router.get('/admin/quotas/events', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const scopeType =
      req.query.scopeType === 'user' || req.query.scopeType === 'workspace'
        ? req.query.scopeType
        : undefined;
    const limitType =
      req.query.limitType === 'rpm' ||
      req.query.limitType === 'daily_requests' ||
      req.query.limitType === 'monthly_tokens' ||
      req.query.limitType === 'monthly_cost'
        ? req.query.limitType
        : undefined;
    const userId = req.query.userId ? parseBoundedInt(req.query.userId, 0, 1, 2_147_483_647) || undefined : undefined;
    const workspaceId = req.query.workspaceId
      ? parseBoundedInt(req.query.workspaceId, 0, 1, 2_147_483_647) || undefined
      : undefined;
    const days = parseBoundedInt(req.query.days, 7, 1, 90);
    const limit = parseBoundedInt(req.query.limit, 100, 1, 300);

    const events = await listRecentRateLimitEvents({
      scopeType,
      userId,
      workspaceId,
      limitType,
      days,
      limit,
    });

    res.json({ events, count: events.length, days });
  } catch (error) {
    console.error('Failed to load rate limit events:', error);
    res.status(500).json({ error: 'Could not load throttling events.' });
  }
});

export default router;
