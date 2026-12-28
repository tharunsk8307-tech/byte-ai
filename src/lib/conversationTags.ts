import { useCallback, useEffect, useState } from 'react';

export interface TagColorOption {
  id: string;
  label: string;
  dot: string;
  badge: string;
}

export const TAG_COLORS: TagColorOption[] = [
  {
    id: 'violet',
    label: 'Violet',
    dot: 'bg-violet-500',
    badge: 'border-violet-500/30 bg-violet-500/12 text-violet-700 dark:text-violet-300',
  },
  {
    id: 'blue',
    label: 'Blue',
    dot: 'bg-sky-500',
    badge: 'border-sky-500/30 bg-sky-500/12 text-sky-700 dark:text-sky-300',
  },
  {
    id: 'emerald',
    label: 'Green',
    dot: 'bg-emerald-500',
    badge: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  },
  {
    id: 'amber',
    label: 'Amber',
    dot: 'bg-amber-500',
    badge: 'border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-amber-300',
  },
  {
    id: 'rose',
    label: 'Rose',
    dot: 'bg-rose-500',
    badge: 'border-rose-500/30 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  },
  {
    id: 'cyan',
    label: 'Cyan',
    dot: 'bg-cyan-500',
    badge: 'border-cyan-500/30 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    dot: 'bg-indigo-500',
    badge: 'border-indigo-500/30 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
  },
  {
    id: 'slate',
    label: 'Slate',
    dot: 'bg-slate-400',
    badge: 'border-slate-400/30 bg-slate-500/12 text-slate-700 dark:text-slate-300',
  },
];

export interface ConversationTag {
  id: string;
  name: string;
  color: string;
}

interface StoredTagData {
  tags: ConversationTag[];
  assignments: Record<string, string[]>;
}

const DEFAULT_TAGS: ConversationTag[] = [
  { id: 'tag-work', name: 'Work', color: 'blue' },
  { id: 'tag-code', name: 'Code', color: 'violet' },
  { id: 'tag-study', name: 'Study', color: 'emerald' },
  { id: 'tag-ideas', name: 'Ideas', color: 'amber' },
];

const SYNC_EVENT = 'byteai-conversation-tags-updated';

function storageKey(userKey: string | number | undefined): string {
  return `byteai-conv-tags-${userKey ?? 'default'}`;
}

export function getTagColor(colorId: string): TagColorOption {
  return TAG_COLORS.find((c) => c.id === colorId) ?? TAG_COLORS[0];
}

function readTagData(userKey: string | number | undefined): StoredTagData {
  if (typeof window === 'undefined') {
    return { tags: DEFAULT_TAGS, assignments: {} };
  }
  try {
    const raw = window.localStorage.getItem(storageKey(userKey));
    if (!raw) return { tags: DEFAULT_TAGS, assignments: {} };
    const parsed = JSON.parse(raw) as Partial<StoredTagData>;
    return {
      tags: Array.isArray(parsed.tags) ? parsed.tags : DEFAULT_TAGS,
      assignments: parsed.assignments && typeof parsed.assignments === 'object' ? parsed.assignments : {},
    };
  } catch {
    return { tags: DEFAULT_TAGS, assignments: {} };
  }
}

function writeTagData(userKey: string | number | undefined, data: StoredTagData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(userKey), JSON.stringify(data));
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: { key: storageKey(userKey) } }));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function useConversationTags(userKey: string | number | undefined) {
  const [data, setData] = useState<StoredTagData>(() => readTagData(userKey));

  useEffect(() => {
    setData(readTagData(userKey));
  }, [userKey]);

  useEffect(() => {
    const key = storageKey(userKey);
    const onSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === key) {
        setData(readTagData(userKey));
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === key) setData(readTagData(userKey));
    };
    window.addEventListener(SYNC_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SYNC_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, [userKey]);

  const createTag = useCallback(
    (name: string, color: string): ConversationTag | null => {
      const trimmed = name.trim().slice(0, 28);
      if (!trimmed) return null;
      const current = readTagData(userKey);
      const existing = current.tags.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) return existing;
      const nextTag: ConversationTag = {
        id: `tag-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        color: TAG_COLORS.some((c) => c.id === color) ? color : 'violet',
      };
      const next = { ...current, tags: [...current.tags, nextTag] };
      writeTagData(userKey, next);
      setData(next);
      return nextTag;
    },
    [userKey],
  );

  const deleteTag = useCallback(
    (tagId: string) => {
      const current = readTagData(userKey);
      const nextAssignments: Record<string, string[]> = {};
      for (const [convId, ids] of Object.entries(current.assignments)) {
        const filtered = ids.filter((id) => id !== tagId);
        if (filtered.length > 0) nextAssignments[convId] = filtered;
      }
      const next = {
        tags: current.tags.filter((t) => t.id !== tagId),
        assignments: nextAssignments,
      };
      writeTagData(userKey, next);
      setData(next);
    },
    [userKey],
  );

  const updateTagColor = useCallback(
    (tagId: string, color: string) => {
      const current = readTagData(userKey);
      const next = {
        ...current,
        tags: current.tags.map((t) => (t.id === tagId ? { ...t, color } : t)),
      };
      writeTagData(userKey, next);
      setData(next);
    },
    [userKey],
  );

  const toggleConversationTag = useCallback(
    (conversationId: number, tagId: string) => {
      const current = readTagData(userKey);
      const key = String(conversationId);
      const existing = current.assignments[key] ?? [];
      const nextIds = existing.includes(tagId)
        ? existing.filter((id) => id !== tagId)
        : [...existing, tagId];
      const nextAssignments = { ...current.assignments };
      if (nextIds.length > 0) {
        nextAssignments[key] = nextIds;
      } else {
        delete nextAssignments[key];
      }
      const next = { ...current, assignments: nextAssignments };
      writeTagData(userKey, next);
      setData(next);
    },
    [userKey],
  );

  const getConversationTags = useCallback(
    (conversationId: number): ConversationTag[] => {
      const ids = data.assignments[String(conversationId)] ?? [];
      return ids
        .map((id) => data.tags.find((t) => t.id === id))
        .filter((t): t is ConversationTag => Boolean(t));
    },
    [data],
  );

  return {
    tags: data.tags,
    assignments: data.assignments,
    createTag,
    deleteTag,
    updateTagColor,
    toggleConversationTag,
    getConversationTags,
  };
}
