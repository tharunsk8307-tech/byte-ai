import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Plus,
  Search,
  MessageSquare,
  LayoutGrid,
  BarChart3,
  Bot,
  Cpu,
  FileText,
  Globe,
  Database,
  Code2,
  Image as ImageIcon,
  Mic,
  CalendarDays,
  GraduationCap,
  FolderKanban,
  Users,
  Shield,
  Settings,
  Pin,
  Trash2,
  LogOut,
  Zap,
  ArrowUpRight,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import type { Conversation, NavSection } from '../types/app.ts';
import { logOut } from '../lib/firebase.ts';
import { getTagColor, useConversationTags } from '../lib/conversationTags.ts';

interface NavGroup {
  label: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'WORKSPACE',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutGrid },
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'search', label: 'Search Chats', icon: Search },
      { id: 'projects', label: 'Projects', icon: FolderKanban },
      { id: 'workspaces', label: 'Workspaces', icon: Users },
    ],
  },
  {
    label: 'AI STUDIO',
    items: [
      { id: 'agents', label: 'AI Agents', icon: Bot },
      { id: 'research', label: 'AI Research', icon: Globe },
      { id: 'data', label: 'Data Analysis', icon: Database },
      { id: 'code', label: 'Code Assistant', icon: Code2 },
      { id: 'vision', label: 'Image Studio', icon: ImageIcon },
      { id: 'voice', label: 'Voice Assistant', icon: Mic },
      { id: 'meetings', label: 'Meetings', icon: CalendarDays },
      { id: 'education', label: 'AI Teacher', icon: GraduationCap },
    ],
  },
  {
    label: 'ADMINISTRATION',
    items: [
      { id: 'models', label: 'AI Providers', icon: Cpu },
      { id: 'admin', label: 'User Management', icon: Shield, adminOnly: true },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

interface SidebarProps {
  conversations: Conversation[];
  onNewChat: () => void;
  onSelectConversation: (id: number) => void;
  onDeleteConversation: (id: number) => void;
  onTogglePin: (conv: Conversation) => void;
}

export function Sidebar({
  conversations,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onTogglePin,
}: SidebarProps) {
  const {
    activeSection,
    setActiveSection,
    activeConversationId,
    sidebarOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    userProfile,
  } = useAppStore();

  const [chatQuery, setChatQuery] = useState('');
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const { tags, assignments, getConversationTags } = useConversationTags(
    userProfile?.id ?? userProfile?.email,
  );
  const isAdmin = userProfile?.role === 'admin';

  const usedTags = useMemo(() => {
    const activeIds = new Set<string>();
    for (const conv of conversations) {
      for (const tid of assignments[String(conv.id)] ?? []) {
        activeIds.add(tid);
      }
    }
    return tags.filter((t) => activeIds.has(t.id));
  }, [assignments, conversations, tags]);

  const filteredConversations = useMemo(() => {
    const q = chatQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (selectedTagId) {
        const ids = assignments[String(c.id)] ?? [];
        if (!ids.includes(selectedTagId)) return false;
      }
      if (!q) return true;
      const tagNames = getConversationTags(c.id)
        .map((t) => t.name.toLowerCase())
        .join(' ');
      return (
        (c.title || '').toLowerCase().includes(q) ||
        (c.model || '').toLowerCase().includes(q) ||
        tagNames.includes(q)
      );
    });
  }, [assignments, chatQuery, conversations, getConversationTags, selectedTagId]);

  const pinnedConversations = useMemo(
    () => filteredConversations.filter((c) => c.pinned),
    [filteredConversations],
  );
  const recentConversations = useMemo(
    () => filteredConversations.filter((c) => !c.pinned),
    [filteredConversations],
  );

  const userInitial = (userProfile?.displayName || userProfile?.username || userProfile?.email || 'B')
    .trim()
    .charAt(0)
    .toUpperCase();

  const content = (
    <div className="flex h-full w-[264px] flex-col border-r border-slate-200 bg-white dark:border-white/[0.06] dark:bg-[#0F0D1A]">
      {/* Brand Row */}
      <div className="flex h-16 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={() => setActiveSection('overview')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-lg shadow-[#7C5CFF]/25 ring-1 ring-slate-200/80 dark:ring-white/15">
            <img
              src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
              alt="ByteAI"
              className="h-full w-full object-contain"
            />
          </div>
          <span className="font-display text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            ByteAI<span className="text-[#7C5CFF] dark:text-[#A78BFA]">.</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close menu"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-white/[0.06]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-4">
        {/* Inset ByteAI Conversations Panel */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="mb-3 flex items-center gap-2 px-1">
            <Sparkles className="h-4 w-4 text-[#7C5CFF] dark:text-[#A78BFA]" />
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              ByteAI Conversations
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              onNewChat();
              setActiveSection('chat');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-3 py-2.5 text-xs font-semibold text-white shadow-md shadow-[#7C5CFF]/25 transition-all hover:brightness-110 active:scale-[0.99]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New conversation</span>
          </button>

          <div className="relative mt-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={chatQuery}
              onChange={(e) => setChatQuery(e.target.value)}
              placeholder="Search messages and chats"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-2.5 text-xs text-slate-800 placeholder-slate-400 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.06] dark:bg-[#0F0D1A] dark:text-slate-200 dark:placeholder-slate-500"
            />
          </div>

          {usedTags.length > 0 && (
            <div className="mt-2 flex items-center gap-1 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setSelectedTagId(null)}
                className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  selectedTagId === null
                    ? 'border-[#7C5CFF]/50 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                    : 'border-slate-200 bg-white text-slate-500 hover:text-slate-700 dark:border-white/[0.07] dark:bg-[#0F0D1A] dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                All
              </button>
              {usedTags.map((tag) => {
                const color = getTagColor(tag.color);
                const active = selectedTagId === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => setSelectedTagId(active ? null : tag.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      active
                        ? color.badge
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-white/[0.07] dark:bg-[#0F0D1A] dark:text-slate-300 dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${color.dot}`} />
                    <span>{tag.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {pinnedConversations.length > 0 && (
            <div className="mt-3">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.12em] text-[#7C5CFF] dark:text-[#A78BFA]">
                  <Pin className="h-2.5 w-2.5 fill-current" />
                  <span>PINNED</span>
                </span>
                <span className="text-[10px] font-bold tabular-nums text-[#7C5CFF] dark:text-[#A78BFA]">
                  {pinnedConversations.length}
                </span>
              </div>
              <div className="mt-1 space-y-0.5">
                {pinnedConversations.map((conv) => {
                  const isSelected = activeSection === 'chat' && activeConversationId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-xl border px-2 py-1.5 text-xs transition-colors ${
                        isSelected
                          ? 'border-[#7C5CFF]/35 bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-white'
                          : 'border-[#7C5CFF]/15 bg-[#7C5CFF]/[0.06] text-slate-700 hover:bg-[#7C5CFF]/12 dark:border-[#7C5CFF]/20 dark:bg-[#7C5CFF]/[0.08] dark:text-slate-200 dark:hover:bg-[#7C5CFF]/[0.15]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectConversation(conv.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <Pin className="h-3.5 w-3.5 shrink-0 fill-current text-[#7C5CFF] dark:text-[#A78BFA]" />
                        <span className="truncate font-medium">{conv.title}</span>
                        {getConversationTags(conv.id).slice(0, 2).map((t) => (
                          <span
                            key={t.id}
                            title={t.name}
                            className={`h-2 w-2 shrink-0 rounded-full ${getTagColor(t.color).dot}`}
                          />
                        ))}
                      </button>
                      <div className="flex items-center gap-0.5 sm:opacity-70 sm:group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => onTogglePin(conv)}
                          aria-label="Unpin conversation"
                          title="Unpin"
                          className="rounded p-1 text-[#7C5CFF] hover:bg-slate-300/60 dark:text-[#A78BFA] dark:hover:bg-white/10"
                        >
                          <Pin className="h-3 w-3 fill-current" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteConversation(conv.id)}
                          aria-label="Delete conversation"
                          className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-500"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-3 flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold tracking-[0.12em] text-slate-500 dark:text-slate-500">
              RECENT CHATS
            </span>
            <span className="text-[10px] font-bold tabular-nums text-[#7C5CFF] dark:text-[#A78BFA]">
              {recentConversations.length}
            </span>
          </div>

          <div className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto pr-0.5">
            {recentConversations.length === 0 ? (
              <p className="px-2 py-2.5 text-center text-[11px] text-slate-400 dark:text-slate-500">
                {chatQuery
                  ? 'No matching chats'
                  : pinnedConversations.length > 0
                    ? 'All chats are pinned'
                    : 'No conversations yet'}
              </p>
            ) : (
              recentConversations.slice(0, 20).map((conv) => {
                const isSelected = activeSection === 'chat' && activeConversationId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs transition-colors ${
                      isSelected
                        ? 'bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-white'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectConversation(conv.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                      <span className="truncate">{conv.title}</span>
                      {getConversationTags(conv.id).slice(0, 2).map((t) => (
                        <span
                          key={t.id}
                          title={t.name}
                          className={`h-2 w-2 shrink-0 rounded-full ${getTagColor(t.color).dot}`}
                        />
                      ))}
                    </button>
                    <div className="flex items-center gap-0.5 lg:hidden lg:group-hover:flex">
                      <button
                        type="button"
                        onClick={() => onTogglePin(conv)}
                        aria-label="Pin conversation"
                        title="Pin to top"
                        className="rounded p-1 text-slate-400 hover:bg-slate-300/60 hover:text-[#7C5CFF] dark:hover:bg-white/10 dark:hover:text-[#A78BFA]"
                      >
                        <Pin className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteConversation(conv.id)}
                        aria-label="Delete conversation"
                        className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Navigation Groups */}
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((it) => !it.adminOnly || isAdmin);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-[0.12em] text-slate-400 dark:text-slate-500">
                {group.label}
              </p>
              <nav className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveSection(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-white'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.04] dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-[#7C5CFF] dark:text-[#A78BFA]' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          );
        })}
      </div>

      {/* Bottom Promo Card + User Footer */}
      <div className="shrink-0 space-y-2.5 border-t border-slate-200 p-3 dark:border-white/[0.06]">
        <button
          type="button"
          onClick={() => setActiveSection('settings')}
          className="group w-full rounded-2xl border border-[#7C5CFF]/25 bg-gradient-to-br from-[#7C5CFF]/12 via-[#1A1530]/40 to-[#7C5CFF]/5 p-3.5 text-left transition-colors hover:border-[#7C5CFF]/45 dark:from-[#211A3D] dark:via-[#161327] dark:to-[#131020]"
        >
          <div className="mb-2 flex h-7 w-7 items-center justify-center rounded-lg bg-[#7C5CFF]/20 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Zap className="h-3.5 w-3.5" />
          </div>
          <p className="text-xs font-bold text-slate-900 dark:text-white">Unlock more with ByteAI</p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Your AI workspace, all in one place.
          </p>
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#7C5CFF] dark:text-[#A78BFA]">
            <span>Explore settings</span>
            <ArrowUpRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </span>
        </button>

        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7C5CFF] to-[#9B7BFF] text-sm font-bold text-white">
              {userInitial}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                {userProfile?.displayName || userProfile?.username || 'Account'}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {userProfile?.email || userProfile?.role || 'Member'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => logOut()}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500 dark:border-white/[0.08] dark:text-rose-400/80 dark:hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className={`hidden shrink-0 transition-all duration-200 lg:block ${sidebarOpen ? 'w-[264px]' : 'w-0 overflow-hidden'}`}>
        {content}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
