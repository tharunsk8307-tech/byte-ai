import React, { useEffect, useState } from 'react';
import { Globe, Printer, Trash2, ExternalLink, Search } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { SkeletonContentBlock } from '../components/Skeleton.tsx';
import type { ResearchReportItem } from '../types/app.ts';

export function ResearchView() {
  const [reports, setReports] = useState<ResearchReportItem[]>([]);
  const [selected, setSelected] = useState<ResearchReportItem | null>(null);
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<'brief' | 'comprehensive' | 'executive'>('comprehensive');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    authFetch('/api/v1/research')
      .then((r) => r.json())
      .then((d) => {
        const list = d.reports ?? [];
        setReports(list);
        if (list.length) setSelected(list[0]);
      })
      .catch(() => {});
  }, []);

  const runResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/research', {
        method: 'POST',
        body: JSON.stringify({ query: query.trim(), depth, useWebSearch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Research failed.');
      setReports((prev) => [data.report, ...prev]);
      setSelected(data.report);
      setQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research request failed.');
    } finally {
      setLoading(false);
    }
  };

  const deleteReport = async (id: number) => {
    await authFetch(`/api/v1/research/${id}`, { method: 'DELETE' });
    const next = reports.filter((r) => r.id !== id);
    setReports(next);
    if (selected?.id === id) setSelected(next[0] ?? null);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">AI Web Research</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate structured briefings saved to PostgreSQL. Toggle Live Web when your API key includes search grounding quota.
        </p>
      </div>

      <form
        onSubmit={runResearch}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row dark:border-white/[0.07] dark:bg-[#141222] no-print"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Research topic (e.g., Enterprise pgvector indexing benchmarks in 2026)"
            className="w-full rounded-lg border border-slate-300 bg-transparent py-2.5 pl-10 pr-4 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
        </div>
        <select
          value={depth}
          onChange={(e) => setDepth(e.target.value as 'brief' | 'comprehensive' | 'executive')}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#141222]"
        >
          <option value="brief">Brief</option>
          <option value="comprehensive">Comprehensive</option>
          <option value="executive">Executive</option>
        </select>
        <label className="inline-flex cursor-pointer items-center gap-1.5 px-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
          <input
            type="checkbox"
            checked={useWebSearch}
            onChange={(e) => setUseWebSearch(e.target.checked)}
          />
          <span>Live Web</span>
        </label>
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
        >
          <Globe className="h-4 w-4" />
          <span>{loading ? 'Researching...' : 'Run Research'}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4 no-print">
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Saved Reports ({reports.length})
          </h3>
          {reports.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-white/[0.07] dark:bg-[#141222]">
              No reports yet. Submit a research query above.
            </p>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                onClick={() => setSelected(r)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelected(r)}
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                  selected?.id === r.id
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-[#7C5CFF]/10'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.07] dark:bg-[#141222]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="line-clamp-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {r.query}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteReport(r.id);
                    }}
                    aria-label="Delete report"
                    className="rounded p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {r.depth} · {r.sources?.length ?? 0} sources · {new Date(r.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="lg:col-span-8">
          {loading ? (
            <SkeletonContentBlock title="Running research analysis..." />
          ) : selected ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="mb-4 flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/[0.07]">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {selected.query}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {selected.depth} briefing · {new Date(selected.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 no-print dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>

              <MarkdownRenderer content={selected.content} />

              {selected.sources && selected.sources.length > 0 && (
                <div className="mt-6 border-t border-slate-200 pt-4 dark:border-white/[0.07]">
                  <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Cited Web Sources ({selected.sources.length})
                  </p>
                  <div className="space-y-1.5">
                    {selected.sources.map((s, idx) => (
                      <a
                        key={`${s.url}-${idx}`}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 text-xs text-indigo-600 hover:underline dark:text-[#A78BFA]"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{s.title || s.url}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-white/[0.07] dark:bg-[#141222]">
              Select a saved report or run a new web-grounded research query.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
