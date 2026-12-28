import React, { useMemo, useState } from 'react';
import { Search, MessageSquare, ArrowRight, Tag, Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { TAG_COLORS, getTagColor, useConversationTags } from '../lib/conversationTags.ts';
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

interface SearchChatsViewProps {
  onOpenConversation: (id: number) => void;
  conversations?: Conversation[];
}

export function SearchChatsView({ onOpenConversation, conversations = [] }: SearchChatsViewProps) {
  const { userProfile } = useAppStore();
  const {
    tags,
    assignments,
    createTag,
    deleteTag,
    updateTagColor,
    getConversationTags,
  } = useConversationTags(userProfile?.id ?? userProfile?.email);

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [msgs, setMsgs] = useState<MatchedMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [showTagManager, setShowTagManager] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('violet');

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

  const handleCreateTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    createTag(newTagName, newTagColor);
    setNewTagName('');
  };

  const filteredByTag = useMemo(() => {
    if (!selectedTagId) return conversations;
    return conversations.filter((c) => (assignments[String(c.id)] ?? []).includes(selectedTagId));
  }, [assignments, conversations, selectedTagId]);

  const displayedSearchConvs = useMemo(() => {
    if (!selectedTagId) return convs;
    return convs.filter((c) => (assignments[String(c.id)] ?? []).includes(selectedTagId));
  }, [assignments, convs, selectedTagId]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Search & Organize Chats
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Search full message history and organize conversations with color-coded tags.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowTagManager((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-[#7C5CFF]/40 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.06]"
        >
          <Tag className="h-3.5 w-3.5 text-[#7C5CFF] dark:text-[#A78BFA]" />
          <span>{showTagManager ? 'Hide tag manager' : 'Manage tags'}</span>
        </button>
      </div>

      {/* Tag Manager */}
      {showTagManager && (
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-[#141222]">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Color-coded tags</p>
          <form onSubmit={handleCreateTag} className="mt-3 flex flex-wrap items-center gap-2">
            <input
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="New tag name (e.g. Client, Ideas, Research)"
              maxLength={28}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0F0D1A] dark:text-slate-100"
            />
            <div className="flex items-center gap-1.5">
              {TAG_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setNewTagColor(c.id)}
                  title={c.label}
                  aria-label={`Choose ${c.label} color`}
                  className={`h-5 w-5 rounded-full transition-transform ${c.dot} ${
                    newTagColor === c.id ? 'scale-110 ring-2 ring-[#7C5CFF] ring-offset-2 dark:ring-offset-[#141222]' : 'opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={!newTagName.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#7C5CFF] px-3 py-2 text-xs font-semibold text-white transition-all hover:brightness-110 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </button>
          </form>

          {tags.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {tags.map((tag) => {
                const color = getTagColor(tag.color);
                const count = Object.values(assignments).filter((ids) => ids.includes(tag.id)).length;
                return (
                  <div
                    key={tag.id}
                    className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-medium ${color.badge}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const idx = TAG_COLORS.findIndex((c) => c.id === tag.color);
                        const next = TAG_COLORS[(idx + 1) % TAG_COLORS.length];
                        updateTagColor(tag.id, next.id);
                      }}
                      title="Click to cycle color"
                      className={`h-2.5 w-2.5 rounded-full ${color.dot}`}
                    />
                    <span>{tag.name}</span>
                    <span className="text-[10px] opacity-70 tabular-nums">{count}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedTagId === tag.id) setSelectedTagId(null);
                        deleteTag(tag.id);
                      }}
                      aria-label={`Delete ${tag.name} tag`}
                      className="rounded-full p-0.5 opacity-60 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search Form */}
      <form onSubmit={runSearch} className="mt-6 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by keyword, topic, or code snippet..."
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-8 text-sm text-slate-900 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.1] dark:bg-[#141222] dark:text-slate-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearched(false);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading}
          className="rounded-xl bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:brightness-110 disabled:opacity-50"
        >
          {loading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {/* Tag Filter Bar */}
      {tags.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTagId(null)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              selectedTagId === null
                ? 'border-[#7C5CFF]/50 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300'
            }`}
          >
            All ({conversations.length})
          </button>
          {tags.map((tag) => {
            const color = getTagColor(tag.color);
            const count = conversations.filter((c) => (assignments[String(c.id)] ?? []).includes(tag.id)).length;
            const active = selectedTagId === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => setSelectedTagId(active ? null : tag.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? color.badge
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${color.dot}`} />
                <span>{tag.name}</span>
                <span className="text-[10px] opacity-70 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && <SkeletonListCards count={3} />}

      {!loading && !searched && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {selectedTagId
              ? `${tags.find((t) => t.id === selectedTagId)?.name ?? 'Tagged'} Conversations (${filteredByTag.length})`
              : `Recent Conversations (${filteredByTag.length})`}
          </h3>
          {filteredByTag.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              {selectedTagId
                ? 'No conversations have this tag yet. Open any chat and click Tag to organize it.'
                : 'No conversations yet.'}
            </p>
          ) : (
            <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#141222]">
              {filteredByTag.slice(0, 30).map((c) => {
                const cTags = getConversationTags(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenConversation(c.id)}
                    className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <MessageSquare className="h-4 w-4 shrink-0 text-indigo-500 dark:text-[#A78BFA]" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {c.title}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{c.model}</span>
                          <span>·</span>
                          <span>{new Date(c.updatedAt).toLocaleDateString()}</span>
                          {cTags.map((t) => {
                            const col = getTagColor(t.color);
                            return (
                              <span
                                key={t.id}
                                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.2 text-[10px] font-medium ${col.badge}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${col.dot}`} />
                                {t.name}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!loading && searched && (
        <div className="mt-8 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Matching Conversations ({displayedSearchConvs.length})
            </h3>
            {displayedSearchConvs.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">No conversation titles matched.</p>
            ) : (
              <div className="mt-3 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#141222]">
                {displayedSearchConvs.map((c) => {
                  const cTags = getConversationTags(c.id);
                  return (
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
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>{c.folder}</span>
                            <span>·</span>
                            <span>{new Date(c.updatedAt).toLocaleDateString()}</span>
                            {cTags.map((t) => {
                              const col = getTagColor(t.color);
                              return (
                                <span
                                  key={t.id}
                                  className={`inline-flex items-center gap-1 rounded-full border px-1.5 text-[10px] font-medium ${col.badge}`}
                                >
                                  <span className={`h-1.5 w-1.5 rounded-full ${col.dot}`} />
                                  {t.name}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  );
                })}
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
