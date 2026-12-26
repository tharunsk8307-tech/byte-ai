import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  RefreshCw,
  Calendar,
  MessageSquare,
  Zap,
  TrendingUp,
  Sparkles,
  Bot,
  Activity,
  FileText,
  HardDrive,
  Layers,
  CheckCircle2,
  Clock,
  Loader2,
  XCircle,
  Cpu,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { authFetch } from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { SkeletonAnalyticsDashboard } from '../components/Skeleton.tsx';

interface AnalyticsOverviewData {
  scope?: 'admin' | 'personal';
  rangeDays: number;
  totals: {
    users: number;
    conversations: number;
    allConversations: number;
    activeConversations: number;
    messages: number;
    totalRequests: number;
    documents: number;
    storageBytes: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  documentStats: {
    total: number;
    storageBytes: number;
    indexedChunks: number;
    pending: number;
    processing: number;
    completed: number;
    failed: number;
  };
  byModelDetailed: Array<{
    provider: string;
    model: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }>;
  byProviderDetailed: Array<{
    provider: string;
    requests: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }>;
  dailyUsage: Array<{ day: string; tokens: number; inputTokens: number; outputTokens: number; requests: number }>;
  weeklyUsage: Array<{ week: string; tokens: number; requests: number }>;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AnalyticsView() {
  const { userProfile } = useAppStore();
  const isAdmin = userProfile?.role === 'admin';
  const [days, setDays] = useState<number>(30);
  const [scope, setScope] = useState<'admin' | 'personal'>(isAdmin ? 'admin' : 'personal');
  const [data, setData] = useState<AnalyticsOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ days: String(days) });
      if (isAdmin && scope === 'admin') qs.set('scope', 'admin');
      const res = await authFetch(`/api/v1/analytics/overview?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not load analytics.');
      setData(json as AnalyticsOverviewData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [days, isAdmin, scope]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const docTotal = data?.documentStats.total ?? 0;
  const docCompleted = data?.documentStats.completed ?? 0;
  const completionPct = docTotal > 0 ? (docCompleted / docTotal) * 100 : 0;

  const totalRequests = Math.max(0, data?.totals.totalRequests ?? 0);
  const topProvider = data?.byProviderDetailed[0] ?? null;
  const topModel = data?.byModelDetailed[0] ?? null;

  return (
    <div className="mx-auto max-w-[1320px] space-y-8 px-5 py-7 lg:px-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] text-[#7C5CFF] dark:text-[#A78BFA]">
              BYTEAI INTELLIGENCE
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">
              Analytics Overview
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
              Monitor AI usage, provider performance and document insights.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs dark:border-white/[0.08] dark:bg-[#141222]">
              <button
                type="button"
                onClick={() => setScope('admin')}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  scope === 'admin'
                    ? 'bg-[#7C5CFF] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                All Users
              </button>
              <button
                type="button"
                onClick={() => setScope('personal')}
                className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
                  scope === 'personal'
                    ? 'bg-[#7C5CFF] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                My Activity
              </button>
            </div>
          )}

          <div className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              aria-label="Date range"
              className="rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-4 text-xs font-medium text-slate-700 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200"
            >
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={365}>Last 12 months</option>
            </select>
          </div>

          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.05]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <SkeletonAnalyticsDashboard />
      ) : (
        <>
      {/* Usage Overview */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Usage Overview</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Your conversation and AI consumption statistics.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              label: 'Total Requests',
              value: (data?.totals.totalRequests ?? 0).toLocaleString(),
              sub: 'Completed AI responses',
              icon: MessageSquare,
              tile: 'bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]',
              glow: 'bg-[#7C5CFF]/10',
            },
            {
              label: 'Total Tokens',
              value: (data?.totals.totalTokens ?? 0).toLocaleString(),
              sub: 'Input + output tokens',
              icon: Zap,
              tile: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
              glow: 'bg-sky-500/10',
            },
            {
              label: 'Input Tokens',
              value: (data?.totals.inputTokens ?? 0).toLocaleString(),
              sub: 'Tokens sent to AI models',
              icon: TrendingUp,
              tile: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
              glow: 'bg-cyan-500/10',
            },
            {
              label: 'Output Tokens',
              value: (data?.totals.outputTokens ?? 0).toLocaleString(),
              sub: 'Tokens generated by AI',
              icon: Sparkles,
              tile: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
              glow: 'bg-emerald-500/10',
            },
            {
              label: 'Active Conversations',
              value: (data?.totals.activeConversations ?? 0).toLocaleString(),
              sub: 'Conversations with AI responses',
              icon: Bot,
              tile: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
              glow: 'bg-amber-500/10',
            },
            {
              label: 'Total Conversations',
              value: (data?.totals.conversations ?? 0).toLocaleString(),
              sub: 'Conversations created in range',
              icon: Activity,
              tile: 'bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]',
              glow: 'bg-[#7C5CFF]/10',
            },
            {
              label: 'Total Messages',
              value: (data?.totals.messages ?? 0).toLocaleString(),
              sub: 'User + assistant messages',
              icon: MessageSquare,
              tile: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
              glow: 'bg-indigo-500/10',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
              >
                <div className={`pointer-events-none absolute -bottom-6 -right-6 h-20 w-20 rounded-full ${kpi.glow}`} />
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${kpi.tile}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-4 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  {kpi.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-500">{kpi.sub}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Activity Insights */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Activity Insights</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Daily and weekly AI usage trends.</p>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Daily Usage</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Token consumption over time</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="h-60 w-full">
              {(data?.dailyUsage ?? []).length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-slate-500">
                  No daily usage recorded in this date range.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data?.dailyUsage ?? []}>
                    <defs>
                      <linearGradient id="byteTokenGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#7C5CFF" stopOpacity={0.4} />
                        <stop offset="100%" stopColor="#7C5CFF" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141222',
                        borderColor: 'rgba(255,255,255,0.1)',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Area type="monotone" dataKey="tokens" stroke="#8B5CF6" strokeWidth={2} fill="url(#byteTokenGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">Weekly Usage</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Aggregated weekly token consumption</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                <BarChart3 className="h-4 w-4" />
              </div>
            </div>
            <div className="h-60 w-full">
              {(data?.weeklyUsage ?? []).length === 0 ? (
                <div className="flex h-full items-center justify-center text-xs text-slate-500">
                  No weekly usage recorded in this date range.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data?.weeklyUsage ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                    <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#141222',
                        borderColor: 'rgba(255,255,255,0.1)',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Bar dataKey="tokens" fill="#7C5CFF" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Model Statistics */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5 dark:border-white/[0.06]">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Model Statistics</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">AI model-wise request and token statistics</p>
          </div>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
            <Bot className="h-4 w-4" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
              <tr>
                <th className="px-6 py-3.5 font-semibold">Provider</th>
                <th className="px-6 py-3.5 font-semibold">Model</th>
                <th className="px-6 py-3.5 font-semibold">Requests</th>
                <th className="px-6 py-3.5 font-semibold">Input Tokens</th>
                <th className="px-6 py-3.5 font-semibold">Output Tokens</th>
                <th className="px-6 py-3.5 font-semibold">Total Tokens</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-white/[0.05]">
              {(data?.byModelDetailed ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-500">
                    No model requests recorded in this range yet.
                  </td>
                </tr>
              ) : (
                data!.byModelDetailed.map((row) => (
                  <tr key={row.model} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                    <td className="px-6 py-4 text-slate-700 dark:text-slate-200">{row.provider}</td>
                    <td className="px-6 py-4 font-mono font-medium text-[#7C5CFF] dark:text-[#A78BFA]">
                      {row.model}
                    </td>
                    <td className="px-6 py-4 text-slate-700 dark:text-slate-300">{row.requests.toLocaleString()}</td>
                    <td className="px-6 py-4 text-slate-700 dark:text-slate-300">{row.inputTokens.toLocaleString()}</td>
                    <td className="px-6 py-4 text-slate-700 dark:text-slate-300">{row.outputTokens.toLocaleString()}</td>
                    <td className="px-6 py-4 font-semibold text-[#7C5CFF] dark:text-[#A78BFA]">
                      {row.totalTokens.toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Document Insights */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">Document Insights</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Monitor uploaded files, storage and RAG processing.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: 'Total Documents',
              value: (data?.documentStats.total ?? 0).toLocaleString(),
              sub: 'Documents uploaded in range',
              icon: FileText,
              tile: 'bg-[#7C5CFF]/15 text-[#A78BFA]',
              glow: 'bg-[#7C5CFF]/10',
            },
            {
              label: 'Storage Used',
              value: formatBytes(data?.documentStats.storageBytes ?? 0),
              sub: 'Total document file size',
              icon: HardDrive,
              tile: 'bg-sky-500/15 text-sky-400',
              glow: 'bg-sky-500/10',
            },
            {
              label: 'Indexed Chunks',
              value: (data?.documentStats.indexedChunks ?? 0).toLocaleString(),
              sub: 'RAG document chunks',
              icon: Layers,
              tile: 'bg-cyan-500/15 text-cyan-400',
              glow: 'bg-cyan-500/10',
            },
            {
              label: 'Completion Rate',
              value: `${completionPct.toFixed(1)}%`,
              sub: 'Completed / total documents',
              icon: CheckCircle2,
              tile: 'bg-emerald-500/15 text-emerald-400',
              glow: 'bg-emerald-500/10',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
              >
                <div className={`pointer-events-none absolute -bottom-6 -right-6 h-20 w-20 rounded-full ${kpi.glow}`} />
                <div className="flex items-start justify-between">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${kpi.tile}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-4 font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                  {kpi.value}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-500">{kpi.sub}</p>
              </div>
            );
          })}
        </div>

        {/* Processing Status */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="mb-5 flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Processing Status
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Document processing distribution</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
              <FileText className="h-4 w-4" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Pending', value: data?.documentStats.pending ?? 0, icon: Clock, cls: 'bg-amber-500/15 text-amber-400' },
              { label: 'Processing', value: data?.documentStats.processing ?? 0, icon: Loader2, cls: 'bg-sky-500/15 text-sky-400' },
              { label: 'Completed', value: data?.documentStats.completed ?? 0, icon: CheckCircle2, cls: 'bg-emerald-500/15 text-emerald-400' },
              { label: 'Failed', value: data?.documentStats.failed ?? 0, icon: XCircle, cls: 'bg-rose-500/15 text-rose-400' },
            ].map((st) => {
              const Icon = st.icon;
              return (
                <div
                  key={st.label}
                  className="flex items-center gap-3.5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/[0.06] dark:bg-[#100E1B]"
                >
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${st.cls}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{st.label}</p>
                    <p className="font-display text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                      {st.value}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-200">Processing completion</span>
              <span className="tabular-nums text-slate-500 dark:text-slate-400">{completionPct.toFixed(1)}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.07]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, completionPct))}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-500">
              {docCompleted} of {docTotal} documents completed.
            </p>
          </div>
        </div>
      </section>

      {/* Provider & Model Insights */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Provider &amp; Model Insights
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Understand how your AI providers and models are being used.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Most Used Provider</p>
              <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {topProvider ? topProvider.provider : '—'}
              </p>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-500">
                {topProvider ? `${topProvider.requests} requests` : 'No requests yet'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
              <Bot className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">Most Used Model</p>
              <p className="truncate font-mono text-base font-bold text-slate-900 dark:text-white">
                {topModel ? topModel.model : '—'}
              </p>
              <p className="text-xs text-slate-500 tabular-nums dark:text-slate-500">
                {topModel ? `${topModel.requests} requests` : 'No requests yet'}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Provider Distribution */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Provider Distribution
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Share of requests by provider</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
                <Zap className="h-4 w-4" />
              </div>
            </div>
            <div className="space-y-4">
              {(data?.byProviderDetailed ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No provider activity yet.</p>
              ) : (
                data!.byProviderDetailed.map((p) => {
                  const pct = totalRequests > 0 ? (p.requests / totalRequests) * 100 : 0;
                  return (
                    <div key={p.provider}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">{p.provider}</span>
                        <span className="tabular-nums text-slate-500 dark:text-slate-400">
                          {p.requests} requests · {pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-500 to-[#7C5CFF]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span>Input: {p.inputTokens.toLocaleString()}</span>
                        <span>Output: {p.outputTokens.toLocaleString()}</span>
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {p.totalTokens.toLocaleString()} tokens
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Model Distribution */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Model Distribution
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Share of requests by model</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
                <Bot className="h-4 w-4" />
              </div>
            </div>
            <div className="space-y-4">
              {(data?.byModelDetailed ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No model activity yet.</p>
              ) : (
                data!.byModelDetailed.map((m) => {
                  const pct = totalRequests > 0 ? (m.requests / totalRequests) * 100 : 0;
                  return (
                    <div key={m.model}>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-mono font-semibold text-slate-900 dark:text-white">{m.model}</p>
                          <p className="text-[11px] text-slate-500">{m.provider}</p>
                        </div>
                        <span className="tabular-nums text-slate-500 dark:text-slate-400">{pct.toFixed(1)}%</span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#A78BFA] to-[#7C5CFF]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                        <span>{m.requests} requests</span>
                        <span className="font-semibold text-slate-800 dark:text-white">
                          {m.totalTokens.toLocaleString()} tokens
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Provider Statistics Table */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5 dark:border-white/[0.06]">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Provider Statistics
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Detailed token consumption by provider</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
              <Zap className="h-4 w-4" />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
                <tr>
                  <th className="px-6 py-3.5 font-semibold">Provider</th>
                  <th className="px-6 py-3.5 font-semibold">Requests</th>
                  <th className="px-6 py-3.5 font-semibold">Input Tokens</th>
                  <th className="px-6 py-3.5 font-semibold">Output Tokens</th>
                  <th className="px-6 py-3.5 font-semibold">Total Tokens</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-white/[0.05]">
                {(data?.byProviderDetailed ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-slate-500">
                      No provider usage data in this date range.
                    </td>
                  </tr>
                ) : (
                  data!.byProviderDetailed.map((row) => (
                    <tr key={row.provider} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                          <span className="h-2 w-2 rounded-full bg-[#8B5CF6]" />
                          {row.provider}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-700 dark:text-slate-300">
                        {row.requests.toLocaleString()}
                      </td>
                      <td className="px-6 py-4 text-slate-700 dark:text-slate-300">
                        {row.inputTokens.toLocaleString()}
                      </td>
                      <td className="px-6 py-4 text-slate-700 dark:text-slate-300">
                        {row.outputTokens.toLocaleString()}
                      </td>
                      <td className="px-6 py-4 font-semibold text-[#7C5CFF] dark:text-[#A78BFA]">
                        {row.totalTokens.toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
        </>
      )}
    </div>
  );
}
