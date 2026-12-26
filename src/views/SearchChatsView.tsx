import React, { useState } from 'react';
import { Search, MessageSquare, ArrowRight } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { SkeletonListCards } from '../components/Skeleton.tsx';
import type { Conversation } from '../types/app.ts';

interface MatchedMessage {
  id: number;
  conversationId: number;
  conversationTitle: string;
  role: string;
  content: string;
  createdAt: string;
}

export function SearchChatsView({ onOpenConversation }: { onOpenConversation: (id: number) => void }) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [msgs, setMsgs] = useState<MatchedMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/conversations/search?q=${encodeURIComponent(query.trim())}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed.');
      setConvs(data.conversations ?? []);
      setMsgs(data.matchedMessages ?? []);
      setSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 lg:px-8">
      <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Search Conversations</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Search across all saved conversation titles and message history stored in PostgreSQL.
      </p>

      <form onSubmit={runSearch} className="mt-6 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by keyword, topic, or code snippet..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#141222] dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-lg bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
        >
          {loading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {error && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && <SkeletonListCards count={3} />}

      {!loading && searched && (
        <div className="mt-8 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Matching Conversations ({convs.length})
            </h3>
            {convs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">No conversation titles matched.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#141222]">
                {convs.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenConversation(c.id)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <MessageSquare className="h-4 w-4 shrink-0 text-indigo-500 dark:text-[#A78BFA]" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{c.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {c.folder} · {new Date(c.updatedAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Matching Messages ({msgs.length})
            </h3>
            {msgs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">No message contents matched.</p>
            ) : (
              <div className="mt-3 space-y-3">
                {msgs.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpenConversation(m.conversationId)}
                    className="block w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-indigo-300 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-indigo-500/60"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {m.conversationTitle} · {m.role} ·{' '}
                      <span className="tabular-nums">{new Date(m.createdAt).toLocaleDateString()}</span>
                    </p>
                    <p className="mt-1.5 line-clamp-2 text-sm text-slate-700 dark:text-slate-300">{m.content}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
