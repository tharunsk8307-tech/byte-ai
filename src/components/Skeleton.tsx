import React from 'react';

interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = '' }: SkeletonProps) {
  return <div aria-hidden="true" className={`byte-skeleton rounded-lg ${className}`} />;
}

export function SkeletonAppShell() {
  return (
    <div
      role="status"
      aria-label="Loading ByteAI workspace"
      className="byte-ambient-bg flex h-screen w-full overflow-hidden text-slate-900 dark:text-slate-100"
    >
      {/* Sidebar skeleton */}
      <aside className="hidden w-[272px] shrink-0 flex-col border-r border-slate-200 bg-white/95 p-4 lg:flex dark:border-white/[0.06] dark:bg-[#0D0B17]/95">
        <div className="mb-5 flex items-center gap-2.5">
          <Skeleton className="h-9 w-9 rounded-xl" />
          <Skeleton className="h-5 w-24 rounded-md" />
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-white/[0.06] dark:bg-[#141222]">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-8 w-full rounded-xl" />
          <div className="space-y-2 pt-1">
            <Skeleton className="h-7 w-full rounded-lg" />
            <Skeleton className="h-7 w-5/6 rounded-lg" />
            <Skeleton className="h-7 w-4/5 rounded-lg" />
          </div>
        </div>

        <div className="mt-5 space-y-2 px-1">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-full rounded-xl" />
          <Skeleton className="h-8 w-full rounded-xl" />
          <Skeleton className="h-8 w-11/12 rounded-xl" />
          <Skeleton className="h-8 w-full rounded-xl" />
        </div>

        <div className="mt-auto space-y-2.5 pt-4">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/70 p-2 dark:border-white/[0.06]">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-2.5 w-32" />
            </div>
          </div>
        </div>
      </aside>

      {/* Main area skeleton */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/80 px-6 dark:border-white/[0.06] dark:bg-[#0A0812]/80">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 rounded-lg" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="flex items-center gap-2.5">
            <Skeleton className="hidden h-9 w-56 rounded-xl sm:block" />
            <Skeleton className="h-9 w-9 rounded-xl" />
            <Skeleton className="h-9 w-9 rounded-full" />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 space-y-6 overflow-hidden px-5 py-7 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-3.5 w-80 max-w-full" />
            </div>
            <Skeleton className="h-10 w-40 rounded-xl" />
          </div>

          <Skeleton className="h-48 w-full rounded-2xl" />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
              >
                <Skeleton className="h-9 w-9 rounded-xl" />
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-36" />
              </div>
            ))}
          </div>
        </main>
      </div>
      <span className="sr-only">Loading ByteAI workspace...</span>
    </div>
  );
}

export function SkeletonAnalyticsDashboard() {
  return (
    <div role="status" aria-label="Loading analytics" className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
          >
            <div className="flex items-start justify-between">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-9 w-9 rounded-xl" />
            </div>
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-3 w-32" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]"
          >
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
            <Skeleton className="h-52 w-full rounded-xl" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading analytics...</span>
    </div>
  );
}

export function SkeletonTableRows({ rows = 4, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden="true">
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-6 py-4">
              {c === 0 ? (
                <div className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-2.5 w-40" />
                  </div>
                </div>
              ) : (
                <Skeleton className="h-6 w-20 rounded-lg" />
              )}
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function SkeletonModelCards({ count = 4 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading AI providers"
      className="grid grid-cols-1 gap-5 md:grid-cols-2"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <div className="flex items-start gap-3.5">
            <Skeleton className="h-11 w-11 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-3.5 w-full" />
          <div className="flex items-center justify-between border-y border-slate-200 py-3 dark:border-white/[0.06]">
            <Skeleton className="h-6 w-20 rounded-lg" />
            <Skeleton className="h-4 w-32" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
      <span className="sr-only">Loading AI providers...</span>
    </div>
  );
}

export function SkeletonMessageLines({ lines = 3 }: { lines?: number }) {
  const widths = ['w-11/12', 'w-full', 'w-3/5', 'w-5/6', 'w-2/3'];
  return (
    <div role="status" aria-label="Generating response" className="space-y-2.5 py-1">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`h-3.5 ${widths[i % widths.length]}`} />
      ))}
      <span className="sr-only">Generating response...</span>
    </div>
  );
}

export function SkeletonListCards({ count = 3 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading results" className="mt-6 space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-3.5 w-48" />
            <Skeleton className="h-3 w-16" />
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-4/5" />
        </div>
      ))}
      <span className="sr-only">Loading results...</span>
    </div>
  );
}

export function SkeletonContentBlock({ title = 'Generating...' }: { title?: string }) {
  return (
    <div
      role="status"
      aria-label={title}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]"
    >
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-5 w-5 rounded-md" />
        <Skeleton className="h-4 w-44" />
      </div>
      <div className="space-y-2.5">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-4/5" />
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-5/6" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
      <span className="sr-only">{title}</span>
    </div>
  );
}
