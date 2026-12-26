import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  ShieldCheck,
  Search,
  RefreshCw,
  ArrowLeft,
  Calendar,
  Mail,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  BarChart3,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { SkeletonTableRows } from '../components/Skeleton.tsx';

interface AdminUserRow {
  id: number;
  username?: string | null;
  email: string;
  displayName: string;
  role: string;
  plan: string;
  lastLoginAt: string | null;
  createdAt?: string | null;
}

interface AuditRow {
  id: number;
  action: string;
  resource: string;
  userEmail: string | null;
  createdAt: string;
}

export function AdminView() {
  const { setActiveSection } = useAppStore();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'admin' | 'user'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'free' | 'pro' | 'enterprise'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, aRes] = await Promise.all([
        authFetch('/api/v1/admin/users'),
        authFetch('/api/v1/admin/audit'),
      ]);
      if (!uRes.ok) {
        const d = await uRes.json();
        throw new Error(d.error || 'Admin access required.');
      }
      setUsers((await uRes.json()).users ?? []);
      if (aRes.ok) setLogs((await aRes.json()).logs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load user management.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateUser = async (id: number, patch: { role?: string; plan?: string }) => {
    await authFetch(`/api/v1/admin/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    load();
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (planFilter !== 'all' && u.plan !== planFilter) return false;
      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter, planFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageUsers = filteredUsers.slice((safePage - 1) * pageSize, safePage * pageSize);

  const activeCount = pageUsers.filter((u) => Boolean(u.lastLoginAt) || Boolean(u.createdAt)).length;
  const inactiveCount = Math.max(0, pageUsers.length - activeCount);
  const adminsCount = pageUsers.filter((u) => u.role === 'admin').length;

  if (error) {
    return (
      <div className="mx-auto max-w-4xl px-5 py-12">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1320px] space-y-6 px-5 py-7 lg:px-10">
      {/* Top Back Link */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setActiveSection('analytics')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Analytics dashboard</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('analytics')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.06]"
        >
          <BarChart3 className="h-3.5 w-3.5 text-[#A78BFA]" />
          <span>Open Analytics</span>
        </button>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">
              User Management
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
              Manage ByteAI accounts, roles and access.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.06]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Filtered users', value: filteredUsers.length, icon: Users, cls: 'bg-[#7C5CFF]/15 text-[#A78BFA]' },
          { label: 'Active on this page', value: activeCount, icon: UserCheck, cls: 'bg-emerald-500/15 text-emerald-400' },
          { label: 'Inactive on this page', value: inactiveCount, icon: UserX, cls: 'bg-amber-500/15 text-amber-400' },
          { label: 'Admins on this page', value: adminsCount, icon: ShieldCheck, cls: 'bg-sky-500/15 text-sky-400' },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${kpi.cls}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                <p className="font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  {kpi.value}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* All Users Table Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">All users</h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Search, filter and manage registered accounts.
            </p>
          </div>
          <span className="rounded-xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/15 px-3 py-1 text-xs font-semibold tabular-nums text-[#6D28D9] dark:text-[#C4B5FD]">
            {filteredUsers.length} user{filteredUsers.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-3 px-6 py-5">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name or email..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'all' | 'admin' | 'user');
              setPage(1);
            }}
            aria-label="Filter by role"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
          >
            <option value="all">All roles</option>
            <option value="admin">Admin</option>
            <option value="user">User</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => {
              setPlanFilter(e.target.value as 'all' | 'free' | 'pro' | 'enterprise');
              setPage(1);
            }}
            aria-label="Filter by plan"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
          >
            <option value="all">All plans</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="enterprise">Enterprise</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-y border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
              <tr>
                <th className="px-6 py-3.5 font-semibold">User</th>
                <th className="px-6 py-3.5 font-semibold">Role</th>
                <th className="px-6 py-3.5 font-semibold">Plan</th>
                <th className="px-6 py-3.5 font-semibold">Status</th>
                <th className="px-6 py-3.5 font-semibold">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/[0.05]">
              {loading && pageUsers.length === 0 ? (
                <SkeletonTableRows rows={5} cols={5} />
              ) : pageUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-slate-500">
                    No matching users found.
                  </td>
                </tr>
              ) : (
                pageUsers.map((u) => {
                  const initial = (u.displayName || u.email || 'U').trim().charAt(0).toUpperCase();
                  return (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-xs font-bold text-[#7C5CFF] dark:text-[#C4B5FD]">
                            {initial}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {u.displayName}
                            </p>
                            <p className="flex items-center gap-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              <Mail className="h-3 w-3 shrink-0" />
                              {u.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <select
                          value={u.role}
                          onChange={(e) => updateUser(u.id, { role: e.target.value })}
                          className="rounded-xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/10 px-2.5 py-1.5 text-xs font-semibold text-[#6D28D9] focus:border-[#7C5CFF] focus:outline-none dark:text-[#C4B5FD] dark:bg-[#1E1938]"
                        >
                          <option value="user">User</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="px-6 py-4">
                        <select
                          value={u.plan}
                          onChange={(e) => updateUser(u.id, { plan: e.target.value })}
                          className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                        >
                          <option value="free">Free</option>
                          <option value="pro">Pro</option>
                          <option value="enterprise">Enterprise</option>
                        </select>
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Active
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-500 tabular-nums dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-slate-400" />
                          {u.createdAt
                            ? new Date(u.createdAt).toLocaleDateString(undefined, {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : u.lastLoginAt
                              ? new Date(u.lastLoginAt).toLocaleDateString()
                              : '—'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 text-xs text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
          <span className="tabular-nums">
            Showing {filteredUsers.length === 0 ? 0 : (safePage - 1) * pageSize + 1} –{' '}
            {Math.min(safePage * pageSize, filteredUsers.length)} of {filteredUsers.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 dark:border-white/[0.08] dark:hover:bg-white/[0.05]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 dark:border-white/[0.08] dark:hover:bg-white/[0.05]"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Audit Logs Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-white/[0.06]">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Recent Audit Logs
          </h3>
        </div>
        <div className="divide-y divide-slate-200 text-xs dark:divide-white/[0.05]">
          {logs.length === 0 ? (
            <p className="px-6 py-6 text-center text-slate-500">No audit entries yet.</p>
          ) : (
            logs.slice(0, 15).map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3">
                <span className="text-slate-800 dark:text-slate-200">
                  <span className="font-mono font-medium text-[#7C5CFF] dark:text-[#A78BFA]">{l.action}</span>{' '}
                  <span className="text-slate-500">on {l.resource}</span>
                </span>
                <span className="text-slate-500 tabular-nums dark:text-slate-400">
                  {l.userEmail || 'system'} · {new Date(l.createdAt).toLocaleString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
