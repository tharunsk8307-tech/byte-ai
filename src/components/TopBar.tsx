import React, { useEffect, useRef, useState } from 'react';
import { PanelLeft, Sun, Moon, Search, Bell, Menu, MessageSquare, FileText } from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { Conversation, DocumentItem, NavSection } from '../types/app.ts';

const SECTION_META: Record<NavSection, { group: string; label: string }> = {
  overview: { group: 'Workspace', label: 'Overview' },
  chat: { group: 'Workspace', label: 'ByteAI' },
  search: { group: 'Workspace', label: 'Search Chats' },
  analytics: { group: 'Workspace', label: 'Analytics' },
  documents: { group: 'Workspace', label: 'Documents' },
  projects: { group: 'Workspace', label: 'Projects' },
  workspaces: { group: 'Workspace', label: 'Workspaces' },
  agents: { group: 'AI Studio', label: 'AI Agents' },
  research: { group: 'AI Studio', label: 'AI Research' },
  data: { group: 'AI Studio', label: 'Data Analysis' },
  code: { group: 'AI Studio', label: 'Code Assistant' },
  vision: { group: 'AI Studio', label: 'Image Studio' },
  voice: { group: 'AI Studio', label: 'Voice Assistant' },
  meetings: { group: 'AI Studio', label: 'Meetings' },
  education: { group: 'AI Studio', label: 'AI Teacher' },
  models: { group: 'Administration', label: 'AI Providers' },
  admin: { group: 'Administration', label: 'User Management' },
  settings: { group: 'Administration', label: 'Settings' },
};

interface TopBarProps {
  conversations?: Conversation[];
  documents?: DocumentItem[];
  onSelectConversation?: (id: number) => void;
}

export function TopBar({ conversations = [], documents = [], onSelectConversation }: TopBarProps) {
  const {
    theme,
    toggleTheme,
    sidebarOpen,
    setSidebarOpen,
    setMobileMenuOpen,
    activeSection,
    setActiveSection,
    setCommandPaletteOpen,
    userProfile,
  } = useAppStore();

  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bellOpen) return;
    const onClick = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [bellOpen]);

  const meta = SECTION_META[activeSection];
  const initial = (userProfile?.displayName || userProfile?.username || userProfile?.email || 'B')
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md dark:border-white/[0.06] dark:bg-[#0B0914]/90 lg:px-6 no-print">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.06]"
        >
          <Menu className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label="Toggle sidebar"
          className="hidden h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 lg:flex dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.06]"
        >
          <PanelLeft className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="hidden text-slate-400 sm:inline dark:text-slate-500">{meta.group}</span>
          <span className="hidden text-slate-300 sm:inline dark:text-slate-700">/</span>
          <h1 className="truncate font-display font-bold text-slate-900 dark:text-white">
            {meta.label}
          </h1>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="hidden h-9 w-56 items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-400 transition-colors hover:border-[#7C5CFF]/40 sm:flex md:w-64 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-400 dark:hover:border-[#7C5CFF]/50"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Jump to tool or chat...</span>
          </span>
          <kbd className="shrink-0 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-slate-400">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 sm:hidden dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300 dark:hover:bg-white/[0.08]"
        >
          <Search className="h-4 w-4" />
        </button>

        <PWAInstallButton variant="compact" />

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Switch color theme"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 shrink-0 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <div className="relative" ref={bellRef}>
          <button
            type="button"
            onClick={() => setBellOpen((o) => !o)}
            aria-label="Recent notifications"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 shrink-0 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white"
          >
            <Bell className="h-4 w-4" />
          </button>

          {bellOpen && (
            <div className="absolute right-0 top-11 z-40 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-white/[0.09] dark:bg-[#141222]">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-display text-xs font-bold text-slate-900 dark:text-white">
                  Recent Activity
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setBellOpen(false);
                    setActiveSection('settings');
                  }}
                  className="text-[11px] font-medium text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
                >
                  Preferences
                </button>
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {conversations.slice(0, 3).map((c) => (
                  <button
                    key={`bc-${c.id}`}
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      onSelectConversation?.(c.id);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-white/[0.05]"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[#7C5CFF] dark:text-[#A78BFA]" />
                    <span className="truncate text-slate-700 dark:text-slate-200">{c.title}</span>
                  </button>
                ))}
                {documents.slice(0, 2).map((d) => (
                  <button
                    key={`bd-${d.id}`}
                    type="button"
                    onClick={() => {
                      setBellOpen(false);
                      setActiveSection('documents');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-white/[0.05]"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span className="truncate text-slate-700 dark:text-slate-200">{d.title}</span>
                  </button>
                ))}
                {conversations.length === 0 && documents.length === 0 && (
                  <p className="px-2 py-4 text-center text-xs text-slate-500">All caught up.</p>
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setActiveSection('settings')}
          title="Account settings"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C5CFF] to-[#9B7BFF] text-xs font-bold text-white shadow-md shadow-[#7C5CFF]/25"
        >
          {initial}
        </button>
      </div>
    </header>
  );
}
