import React, { useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Plus,
  ArrowUpRight,
  MessageSquare,
  Cpu,
  FileText,
  Zap,
  BarChart3,
  Clock,
  MoreHorizontal,
  Search,
  FolderKanban,
  Users,
  Bot,
  Globe,
  Database,
  Code2,
  Image as ImageIcon,
  Mic,
  CalendarDays,
  GraduationCap,
  Shield,
  Settings,
  SlidersHorizontal,
  X,
  ArrowUp,
  ArrowDown,
  RotateCcw,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import type { Conversation, DocumentItem, NavSection } from '../types/app.ts';

interface OverviewViewProps {
  conversations: Conversation[];
  documents: DocumentItem[];
  onNewChat: () => void;
  onSelectConversation: (id: number) => void;
}

interface ShortcutMeta {
  id: NavSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  toneClass: string;
  arrowHoverClass: string;
  adminOnly?: boolean;
}

const SHORTCUT_CATALOG: ShortcutMeta[] = [
  {
    id: 'chat',
    label: 'AI Chat',
    subtitle: 'Ask anything',
    icon: MessageSquare,
    toneClass: 'bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]',
    arrowHoverClass: 'group-hover:text-[#A78BFA]',
  },
  {
    id: 'research',
    label: 'AI Research',
    subtitle: 'Structured briefings',
    icon: Globe,
    toneClass: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
    arrowHoverClass: 'group-hover:text-cyan-400',
  },
  {
    id: 'documents',
    label: 'Documents',
    subtitle: 'Manage your files',
    icon: FileText,
    toneClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    arrowHoverClass: 'group-hover:text-sky-400',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    subtitle: 'Explore insights',
    icon: BarChart3,
    toneClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    arrowHoverClass: 'group-hover:text-emerald-400',
  },
  {
    id: 'voice',
    label: 'Voice Assistant',
    subtitle: 'Transcribe and speak',
    icon: Mic,
    toneClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
    arrowHoverClass: 'group-hover:text-rose-400',
  },
  {
    id: 'code',
    label: 'Code Assistant',
    subtitle: 'Write and debug code',
    icon: Code2,
    toneClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
    arrowHoverClass: 'group-hover:text-indigo-400',
  },
  {
    id: 'vision',
    label: 'Image Studio',
    subtitle: 'Generate and analyze',
    icon: ImageIcon,
    toneClass: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400',
    arrowHoverClass: 'group-hover:text-fuchsia-400',
  },
  {
    id: 'agents',
    label: 'AI Agents',
    subtitle: 'Run specialized tasks',
    icon: Bot,
    toneClass: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    arrowHoverClass: 'group-hover:text-violet-400',
  },
  {
    id: 'data',
    label: 'Data Analysis',
    subtitle: 'Inspect CSV datasets',
    icon: Database,
    toneClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
    arrowHoverClass: 'group-hover:text-teal-400',
  },
  {
    id: 'meetings',
    label: 'Meetings',
    subtitle: 'Notes and action items',
    icon: CalendarDays,
    toneClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    arrowHoverClass: 'group-hover:text-amber-400',
  },
  {
    id: 'education',
    label: 'AI Teacher',
    subtitle: 'Study and practice',
    icon: GraduationCap,
    toneClass: 'bg-lime-500/15 text-lime-600 dark:text-lime-400',
    arrowHoverClass: 'group-hover:text-lime-400',
  },
  {
    id: 'search',
    label: 'Search Chats',
    subtitle: 'Find past messages',
    icon: Search,
    toneClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    arrowHoverClass: 'group-hover:text-slate-300',
  },
  {
    id: 'projects',
    label: 'Projects',
    subtitle: 'Custom instructions',
    icon: FolderKanban,
    toneClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
    arrowHoverClass: 'group-hover:text-orange-400',
  },
  {
    id: 'workspaces',
    label: 'Workspaces',
    subtitle: 'Collaborate with teams',
    icon: Users,
    toneClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    arrowHoverClass: 'group-hover:text-blue-400',
  },
  {
    id: 'models',
    label: 'AI Providers',
    subtitle: 'Models and endpoints',
    icon: Cpu,
    toneClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    arrowHoverClass: 'group-hover:text-sky-400',
  },
  {
    id: 'admin',
    label: 'User Management',
    subtitle: 'Roles and quotas',
    icon: Shield,
    toneClass: 'bg-red-500/15 text-red-600 dark:text-red-400',
    arrowHoverClass: 'group-hover:text-red-400',
    adminOnly: true,
  },
  {
    id: 'settings',
    label: 'Settings',
    subtitle: 'Account preferences',
    icon: Settings,
    toneClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    arrowHoverClass: 'group-hover:text-slate-300',
  },
];

const DEFAULT_SHORTCUTS: NavSection[] = ['chat', 'documents', 'analytics', 'research'];
const VALID_SHORTCUT_IDS = new Set<NavSection>(SHORTCUT_CATALOG.map((s) => s.id));

function readStoredShortcuts(storageKey: string): NavSection[] {
  if (typeof window === 'undefined') return DEFAULT_SHORTCUTS;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return DEFAULT_SHORTCUTS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_SHORTCUTS;
    const cleaned = parsed.filter(
      (id): id is NavSection => typeof id === 'string' && VALID_SHORTCUT_IDS.has(id as NavSection),
    );
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : DEFAULT_SHORTCUTS;
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

function writeStoredShortcuts(storageKey: string, ids: NavSection[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(ids));
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.max(1, Math.floor(diffMs / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export function OverviewView({
  conversations,
  documents,
  onNewChat,
  onSelectConversation,
}: OverviewViewProps) {
  const { userProfile, setActiveSection } = useAppStore();
  const isAdmin = userProfile?.role === 'admin';
  const storageKey = `byteai-overview-shortcuts-${userProfile?.id ?? 'default'}`;

  const [pinnedIds, setPinnedIds] = useState<NavSection[]>(() => readStoredShortcuts(storageKey));
  const [editingShortcuts, setEditingShortcuts] = useState(false);

  useEffect(() => {
    setPinnedIds(readStoredShortcuts(storageKey));
  }, [storageKey]);

  const updatePinned = (next: NavSection[]) => {
    setPinnedIds(next);
    writeStoredShortcuts(storageKey, next);
  };

  const availableCatalog = useMemo(
    () => SHORTCUT_CATALOG.filter((s) => !s.adminOnly || isAdmin),
    [isAdmin],
  );

  const pinnedShortcuts = useMemo(
    () =>
      pinnedIds
        .map((id) => availableCatalog.find((s) => s.id === id))
        .filter((s): s is ShortcutMeta => Boolean(s)),
    [pinnedIds, availableCatalog],
  );

  const unpinnedShortcuts = useMemo(
    () => availableCatalog.filter((s) => !pinnedIds.includes(s.id)),
    [availableCatalog, pinnedIds],
  );

  const moveShortcut = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pinnedIds.length) return;
    const next = [...pinnedIds];
    [next[index], next[target]] = [next[target], next[index]];
    updatePinned(next);
  };

  const removeShortcut = (id: NavSection) => {
    if (pinnedIds.length <= 1) return;
    updatePinned(pinnedIds.filter((item) => item !== id));
  };

  const addShortcut = (id: NavSection) => {
    if (pinnedIds.includes(id)) return;
    updatePinned([...pinnedIds, id]);
  };

  const firstName = useMemo(() => {
    const raw = (userProfile?.displayName || userProfile?.username || 'there').trim();
    return raw.split(/\s+/)[0] || 'there';
  }, [userProfile]);

  const uniqueModels = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      if (c.model) set.add(c.model);
    }
    return set.size;
  }, [conversations]);

  const processedDocsCount = useMemo(
    () =>
      documents.filter((d) => {
        const s = (d.status || '').toLowerCase();
        return s === 'completed' || s === 'indexed' || s === 'ready';
      }).length,
    [documents],
  );

  const recentActivity = useMemo(() => {
    const convItems = conversations.slice(0, 6).map((c) => ({
      id: `conv-${c.id}`,
      kind: 'conversation' as const,
      title: c.title || 'Untitled conversation',
      subtitle: `Conversation using ${c.model || 'gemini-helium'}`,
      date: c.updatedAt || c.createdAt,
      onClick: () => onSelectConversation(c.id),
    }));
    const docItems = documents.slice(0, 4).map((d) => ({
      id: `doc-${d.id}`,
      kind: 'document' as const,
      title: d.title || d.filename,
      subtitle: `Document · ${(d.status || 'completed').toLowerCase()}`,
      date: d.createdAt,
      onClick: () => setActiveSection('documents'),
    }));
    return [...convItems, ...docItems]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 6);
  }, [conversations, documents, onSelectConversation, setActiveSection]);

  const handleStartChat = () => {
    onNewChat();
    setActiveSection('chat');
  };

  return (
    <div className="mx-auto flex min-h-full w-full min-w-0 max-w-[1320px] flex-col justify-between px-4 py-6 sm:px-5 sm:py-7 lg:px-10">
      <div className="min-w-0 space-y-6">
        {/* Greeting Header */}
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-[#7C5CFF] dark:text-[#A78BFA]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
              <span>YOUR AI WORKSPACE</span>
            </div>
            <h1 className="flex flex-wrap items-center gap-2 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[34px] dark:text-white">
              <span className="break-words">Good to see you, {firstName}</span>
              <Sparkles className="h-6 w-6 shrink-0 text-[#9B7BFF]" />
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              What would you like to create or explore today?
            </p>
          </div>

          <button
            type="button"
            onClick={handleStartChat}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/25 transition-transform hover:scale-[1.01] hover:brightness-110 active:scale-[0.99]"
          >
            <Plus className="h-4 w-4" />
            <span>New conversation</span>
          </button>
        </div>

        {/* Hero Banner Card */}
        <section className="byte-hero-surface relative overflow-hidden rounded-2xl border border-white/[0.08] p-5 text-white sm:p-10">
          <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/[0.05]" />
          <div className="pointer-events-none absolute -bottom-32 right-24 h-72 w-72 rounded-full border border-white/[0.04]" />

          <div className="relative z-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <div className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#B4A0FF]">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>MEET YOUR AI ASSISTANT</span>
              </div>
              <h2 className="font-display text-2xl font-bold leading-[1.12] tracking-tight text-white sm:text-[40px] [text-wrap:balance]">
                Ideas into reality.
                <br />
                Powered by intelligence.
              </h2>
              <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-300/85">
                Think, create, research and build faster with your personal AI workspace.
              </p>
              <button
                type="button"
                onClick={handleStartChat}
                className="mt-6 inline-flex items-center gap-2 rounded-xl border border-[#7C5CFF]/50 bg-[#7C5CFF]/15 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7C5CFF]/25"
              >
                <span>Start a conversation</span>
                <ArrowUpRight className="h-4 w-4" />
              </button>
            </div>

            {/* Orbital Visual Emblem */}
            <div className="hidden items-center justify-center lg:col-span-5 lg:flex">
              <div className="relative flex h-56 w-56 items-center justify-center">
                <div className="absolute inset-0 rounded-full border border-white/[0.09]" />
                <div className="absolute inset-4 rounded-full border border-[#8B5CF6]/20 rotate-12" />
                <div className="absolute inset-7 rounded-full border border-dashed border-white/[0.08] -rotate-12" />

                {/* Floating nodes */}
                <div className="absolute -left-3 top-6 flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1B1730]/90 text-slate-200 shadow-lg">
                  <Cpu className="h-4.5 w-4.5" />
                </div>
                <div className="absolute -right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-xl border border-white/10 bg-[#1B1730]/90 text-slate-200 shadow-lg">
                  <MessageSquare className="h-4.5 w-4.5" />
                </div>
                <div className="absolute -bottom-1 left-2 flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#1B1730]/90 text-slate-200 shadow-lg">
                  <Zap className="h-4.5 w-4.5" />
                </div>

                {/* Glowing tilted center tile */}
                <div className="byte-violet-glow flex h-28 w-28 rotate-[8deg] items-center justify-center overflow-hidden rounded-[26px] bg-white p-2 ring-1 ring-white/30">
                  <img
                    src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
                    alt="ByteAI logo"
                    className="h-full w-full -rotate-[8deg] object-contain"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4 KPI Stat Cards */}
        <section className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveSection('search')}
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#7C5CFF]/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-[#7C5CFF]/45"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
                <MessageSquare className="h-4.5 w-4.5" />
              </div>
              <MoreHorizontal className="h-4 w-4 text-slate-400 transition-colors group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
            </div>
            <p className="mt-5 text-xs font-medium text-slate-500 dark:text-slate-400">Total conversations</p>
            <p className="mt-1 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
              {conversations.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">Active conversation history</p>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('models')}
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-sky-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-sky-400/45"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <Cpu className="h-4.5 w-4.5" />
              </div>
              <MoreHorizontal className="h-4 w-4 text-slate-400 transition-colors group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
            </div>
            <p className="mt-5 text-xs font-medium text-slate-500 dark:text-slate-400">Models used</p>
            <p className="mt-1 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
              {uniqueModels}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">Unique models across your chats</p>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('documents')}
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-emerald-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-emerald-400/45"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <FileText className="h-4.5 w-4.5" />
              </div>
              <MoreHorizontal className="h-4 w-4 text-slate-400 transition-colors group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
            </div>
            <p className="mt-5 text-xs font-medium text-slate-500 dark:text-slate-400">Documents</p>
            <p className="mt-1 font-display text-3xl font-bold text-slate-900 tabular-nums dark:text-white">
              {documents.length}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">
              {processedDocsCount} successfully processed
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-amber-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-amber-400/45"
          >
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Zap className="h-4.5 w-4.5" />
              </div>
              <MoreHorizontal className="h-4 w-4 text-slate-400 transition-colors group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300" />
            </div>
            <p className="mt-5 text-xs font-medium text-slate-500 dark:text-slate-400">Account status</p>
            <p className="mt-1 font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              Active
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-500">
              {userProfile?.role === 'admin' ? 'Admin verified' : 'Workspace verified'}
            </p>
          </button>
        </section>

        {/* Bottom 2-Column Section */}
        <section className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Recent Activity */}
          <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-7 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Recent activity
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Your workspace at a glance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('search')}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
              >
                <span>View all</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-5 space-y-2">
              {recentActivity.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500 dark:border-white/[0.08] dark:text-slate-400">
                  No recent conversations or documents yet. Start a conversation to see activity here.
                </div>
              ) : (
                recentActivity.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className="flex w-full min-w-0 items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-slate-50 sm:px-3 dark:hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          item.kind === 'conversation'
                            ? 'bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]'
                            : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {item.kind === 'conversation' ? (
                          <MessageSquare className="h-4 w-4" />
                        ) : (
                          <FileText className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400 tabular-nums dark:text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {formatRelativeTime(item.date)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Customizable Quick Access Shortcuts */}
          <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-5 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Quick access
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editingShortcuts ? 'Pin, remove, or reorder tools' : 'Jump right into your work'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {editingShortcuts && (
                  <button
                    type="button"
                    onClick={() => updatePinned(DEFAULT_SHORTCUTS)}
                    title="Reset to defaults"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.06]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span className="hidden sm:inline">Reset</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingShortcuts((prev) => !prev)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    editingShortcuts
                      ? 'border-[#7C5CFF] bg-[#7C5CFF] text-white'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{editingShortcuts ? 'Done' : 'Customize'}</span>
                </button>
              </div>
            </div>

            {editingShortcuts ? (
              <div className="mt-4 space-y-4">
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-slate-500">
                    PINNED ({pinnedShortcuts.length})
                  </p>
                  {pinnedShortcuts.map((item, idx) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.id}
                        className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-2 dark:border-white/[0.07] dark:bg-[#0E0C18]"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.toneClass}`}>
                            <Icon className="h-4 w-4" />
                          </div>
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {item.label}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => moveShortcut(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move ${item.label} up`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-white/10"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveShortcut(idx, 1)}
                            disabled={idx === pinnedShortcuts.length - 1}
                            aria-label={`Move ${item.label} down`}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-white/10"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeShortcut(item.id)}
                            disabled={pinnedShortcuts.length <= 1}
                            aria-label={`Remove ${item.label}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500 disabled:opacity-30"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {unpinnedShortcuts.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-slate-500">
                      ADD TOOLS
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {unpinnedShortcuts.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => addShortcut(item.id)}
                            className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#7C5CFF]/50 hover:bg-[#7C5CFF]/10 dark:border-white/[0.08] dark:bg-[#19162B] dark:text-slate-200 dark:hover:border-[#7C5CFF]/50"
                          >
                            <Plus className="h-3 w-3 shrink-0 text-[#7C5CFF] dark:text-[#A78BFA]" />
                            <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-5 space-y-2">
                {pinnedShortcuts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => (item.id === 'chat' ? handleStartChat() : setActiveSection(item.id))}
                      className="group flex w-full min-w-0 items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-slate-50 sm:px-3 sm:py-3 dark:hover:bg-white/[0.04]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.toneClass}`}>
                          <Icon className="h-4.5 w-4.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {item.label}
                          </p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <ArrowUpRight
                        className={`h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${item.arrowHoverClass}`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Footer */}
      <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-white/[0.06] dark:text-slate-500">
        <span>© {new Date().getFullYear()} ByteAI Workspace</span>
        <span className="inline-flex items-center gap-1.5">
          <span>Built for ideas that matter</span>
          <Sparkles className="h-3 w-3 text-[#7C5CFF] dark:text-[#A78BFA]" />
        </span>
      </footer>
    </div>
  );
}
