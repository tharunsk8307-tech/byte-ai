import React, { useEffect, useRef, useState } from 'react';
import { Globe, Printer, Trash2, ExternalLink, Search, RotateCcw, Square, Loader2 } from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import { SkeletonMessageLines } from '../components/Skeleton.tsx';
import type { ResearchReportItem } from '../types/app.ts';

const RESEARCH_CLIENT_TIMEOUT_MS = 60_000;

export function ResearchView() {
  const [reports, setReports] = useState<ResearchReportItem[]>([]);
  const [selected, setSelected] = useState<ResearchReportItem | null>(null);
  const [query, setQuery] = useState('');
  const [depth, setDepth] = useState<'brief' | 'comprehensive' | 'executive'>('comprehensive');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressDetail, setProgressDetail] = useState('Starting research...');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [streamPreview, setStreamPreview] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastAttempt, setLastAttempt] = useState<{
    query: string;
    depth: 'brief' | 'comprehensive' | 'executive';
    useWebSearch: boolean;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const timedOutRef = useRef(false);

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

  useEffect(() => {
    if (!loading) return;
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const executeResearch = async (
    targetQuery: string,
    targetDepth: 'brief' | 'comprehensive' | 'executive',
    targetWebSearch: boolean,
  ) => {
    const trimmed = targetQuery.trim();
    if (trimmed.length < 4) {
      setError('Please enter a research topic of at least 4 characters.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    timedOutRef.current = false;

    const timeoutId = window.setTimeout(() => {
      timedOutRef.current = true;
      controller.abort();
    }, RESEARCH_CLIENT_TIMEOUT_MS);

    setLastAttempt({ query: trimmed, depth: targetDepth, useWebSearch: targetWebSearch });
    setLoading(true);
    setError(null);
    setStreamPreview('');
    setProgressDetail('Connecting to ByteAI research engine...');

    try {
      const token = await getAuthToken();
      const res = await fetch('/api/v1/research/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          query: trimmed,
          depth: targetDepth,
          useWebSearch: targetWebSearch,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({ error: `Research failed (HTTP ${res.status}).` }));
        throw new Error((errBody as { error?: string }).error || `Research failed (HTTP ${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'message';
      let completedReport: ResearchReportItem | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.replace(/\r$/, '');
          if (!line) {
            currentEvent = 'message';
            continue;
          }
          if (line.startsWith(':')) continue;
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            const raw = line.slice(6).trim();
            if (!raw) continue;
            let payload: Record<string, unknown>;
            try {
              payload = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              continue;
            }
            if (currentEvent === 'progress' && typeof payload.detail === 'string') {
              setProgressDetail(payload.detail);
            } else if (currentEvent === 'delta' && typeof payload.text === 'string') {
              setStreamPreview((prev) => prev + payload.text);
            } else if (currentEvent === 'done' && payload.report) {
              completedReport = payload.report as ResearchReportItem;
              setReports((prev) => [completedReport!, ...prev.filter((r) => r.id !== completedReport!.id)]);
              setSelected(completedReport);
              setStreamPreview('');
              setQuery('');
              setError(null);
            } else if (currentEvent === 'error') {
              throw new Error(
                typeof payload.error === 'string' && payload.error.trim()
                  ? payload.error
                  : 'Research failed on the server.',
              );
            }
          }
        }
      }

      if (!completedReport && !controller.signal.aborted) {
        throw new Error('Research stream ended before a report was saved. Please retry.');
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        if (timedOutRef.current) {
          setError('Research timed out after 60 seconds. Try disabling Live Web or tap Retry.');
        }
      } else {
        setError(err instanceof Error ? err.message : 'Research request failed.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      abortRef.current = null;
      setLoading(false);
    }
  };

  const runResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    await executeResearch(query, depth, useWebSearch);
  };

  const cancelResearch = () => {
    timedOutRef.current = false;
    abortRef.current?.abort();
    setLoading(false);
    setProgressDetail('Cancelled.');
  };

  const deleteReport = async (id: number) => {
    await authFetch(`/api/v1/research/${id}`, { method: 'DELETE' });
    const next = reports.filter((r) => r.id !== id);
    setReports(next);
    if (selected?.id === id) setSelected(next[0] ?? null);
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-3 py-6 sm:px-4 sm:py-8 lg:px-8">
      <div className="min-w-0">
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">AI Web Research</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate structured briefings saved to PostgreSQL. Toggle Live Web when your API key includes search grounding quota.
        </p>
      </div>

      <form
        onSubmit={runResearch}
        className="flex w-full min-w-0 max-w-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:p-4 dark:border-white/[0.07] dark:bg-[#141222] no-print"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Research topic (e.g., Enterprise pgvector indexing benchmarks in 2026)"
            className="w-full min-w-0 rounded-lg border border-slate-300 bg-transparent py-2.5 pl-10 pr-4 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <select
            value={depth}
            onChange={(e) => setDepth(e.target.value as 'brief' | 'comprehensive' | 'executive')}
            className="min-w-0 max-w-full flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm sm:flex-initial dark:border-slate-700 dark:bg-[#141222]"
          >
            <option value="brief">Brief</option>
            <option value="comprehensive">Comprehensive</option>
            <option value="executive">Executive</option>
          </select>
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 px-2 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
            <input
              type="checkbox"
              checked={useWebSearch}
              onChange={(e) => setUseWebSearch(e.target.checked)}
            />
            <span>Live Web</span>
          </label>
          {loading ? (
            <button
              type="button"
              onClick={cancelResearch}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-rose-700"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!query.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
            >
              <Globe className="h-4 w-4" />
              <span>Run Research</span>
            </button>
          )}
        </div>
      </form>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          {lastAttempt && (
            <button
              type="button"
              onClick={() =>
                void executeResearch(
                  lastAttempt.query,
                  lastAttempt.depth,
                  lastAttempt.useWebSearch,
                )
              }
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 dark:bg-rose-500/30 dark:text-rose-100 dark:hover:bg-rose-500/45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-2 lg:col-span-4 no-print">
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
                className={`min-w-0 cursor-pointer rounded-xl border p-3.5 transition-colors ${
                  selected?.id === r.id
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-[#7C5CFF]/10'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.07] dark:bg-[#141222]'
                }`}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 line-clamp-2 break-words text-sm font-medium text-slate-900 dark:text-slate-100">
                    {r.query}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteReport(r.id);
                    }}
                    aria-label="Delete report"
                    className="shrink-0 rounded p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 truncate text-xs text-slate-500 tabular-nums">
                  {r.depth} · {r.sources?.length ?? 0} sources · {new Date(r.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="min-w-0 lg:col-span-8">
          {loading ? (
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-white/[0.07]">
                <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-100">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#7C5CFF] dark:text-[#A78BFA]" />
                  <span className="min-w-0 break-words">{progressDetail}</span>
                </span>
                <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                  {elapsedSec}s / 60s
                </span>
              </div>
              {streamPreview ? (
                <MarkdownRenderer content={streamPreview} isStreaming />
              ) : (
                <SkeletonMessageLines lines={4} />
              )}
            </div>
          ) : selected ? (
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="mb-4 flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-white/[0.07]">
                <div className="min-w-0 flex-1">
                  <h3 className="break-words font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {selected.query}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {selected.depth} briefing · {new Date(selected.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 no-print dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>

              <MarkdownRenderer content={selected.content} />
              <ResultActionBar
                className="mt-4"
                title={selected.query}
                content={selected.content}
                chatPromptPrefix={`Follow up on this research briefing about "${selected.query}":`}
                filename={`research-${selected.query}`}
              />

              {selected.sources && selected.sources.length > 0 && (
                <div className="mt-6 min-w-0 border-t border-slate-200 pt-4 dark:border-white/[0.07]">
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
                        className="flex min-w-0 items-center gap-1.5 text-xs text-indigo-600 hover:underline dark:text-[#A78BFA]"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="min-w-0 truncate">{s.title || s.url}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 sm:p-12 dark:border-white/[0.07] dark:bg-[#141222]">
              Select a saved report or run a new web-grounded research query.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
