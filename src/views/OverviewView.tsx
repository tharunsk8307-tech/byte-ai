import React, { useMemo } from 'react';
import {
  Sparkles,
  Plus,
  ArrowUpRight,
  MessageSquare,
  Cpu,
  FileText,
  Zap,
  FolderOpen,
  BarChart3,
  Clock,
  MoreHorizontal,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import type { Conversation, DocumentItem } from '../types/app.ts';

interface OverviewViewProps {
  conversations: Conversation[];
  documents: DocumentItem[];
  onNewChat: () => void;
  onSelectConversation: (id: number) => void;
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
    <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-[1320px] flex-col justify-between px-5 py-7 lg:px-10">
      <div className="space-y-6">
        {/* Greeting Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-[#7C5CFF] dark:text-[#A78BFA]">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>YOUR AI WORKSPACE</span>
            </div>
            <h1 className="flex items-center gap-2.5 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-[34px] dark:text-white">
              <span>Good to see you, {firstName}</span>
              <Sparkles className="h-6 w-6 text-[#9B7BFF]" />
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              What would you like to create or explore today?
            </p>
          </div>

          <button
            type="button"
            onClick={handleStartChat}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/25 transition-transform hover:scale-[1.01] hover:brightness-110 active:scale-[0.99]"
          >
            <Plus className="h-4 w-4" />
            <span>New conversation</span>
          </button>
        </div>

        {/* Hero Banner Card */}
        <section className="byte-hero-surface relative overflow-hidden rounded-2xl border border-white/[0.08] p-7 text-white sm:p-10">
          <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full border border-white/[0.05]" />
          <div className="pointer-events-none absolute -bottom-32 right-24 h-72 w-72 rounded-full border border-white/[0.04]" />

          <div className="relative z-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#B4A0FF]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>MEET YOUR AI ASSISTANT</span>
              </div>
              <h2 className="font-display text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-[40px] [text-wrap:balance]">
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
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <button
            type="button"
            onClick={() => setActiveSection('search')}
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#7C5CFF]/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-[#7C5CFF]/45"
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
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-sky-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-sky-400/45"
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
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-emerald-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-emerald-400/45"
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
            className="group rounded-2xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-amber-500/40 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-amber-400/45"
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
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Recent Activity */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-8 dark:border-white/[0.07] dark:bg-[#141222]">
            <div className="flex items-start justify-between gap-4">
              <div>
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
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
                    className="flex w-full items-center justify-between gap-4 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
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
                      <div className="min-w-0">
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

          {/* Quick Access */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-4 dark:border-white/[0.07] dark:bg-[#141222]">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Quick access
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Jump right into your work
            </p>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                onClick={handleStartChat}
                className="group flex w-full items-center justify-between rounded-xl px-3 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
                    <MessageSquare className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">AI Chat</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Ask anything</p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#A78BFA]" />
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('documents')}
                className="group flex w-full items-center justify-between rounded-xl px-3 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
                    <FolderOpen className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Documents</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Manage your files</p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-400" />
              </button>

              <button
                type="button"
                onClick={() => setActiveSection('analytics')}
                className="group flex w-full items-center justify-between rounded-xl px-3 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.04]"
              >
                <div className="flex items-center gap-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <BarChart3 className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">Analytics</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Explore insights</p>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-emerald-400" />
              </button>
            </div>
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
