import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  Plus,
  LayoutGrid,
  FileText,
  BarChart3,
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
  Cpu,
  Shield,
  Settings,
  Sun,
  Moon,
  Columns2,
  MessageSquare,
  Pin,
  Tag,
  CornerDownLeft,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import { getTagColor, useConversationTags } from '../lib/conversationTags.ts';
import type { Conversation, NavSection } from '../types/app.ts';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  conversations: Conversation[];
  onNewChat: () => void;
  onSelectConversation: (id: number) => void;
  onStartCompareMode: () => void;
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Tools & Views' | 'Conversations';
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  pinned?: boolean;
  tagDots?: string[];
  run: () => void;
}

const TOOL_ITEMS: Array<{
  id: NavSection;
  label: string;
  subtitle: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}> = [
  { id: 'overview', label: 'Overview', subtitle: 'Workspace home & shortcuts', keywords: 'home dashboard', icon: LayoutGrid },
  { id: 'chat', label: 'ByteAI Chat', subtitle: 'Main AI assistant with vision & voice', keywords: 'message prompt talk', icon: Sparkles },
  { id: 'search', label: 'Search Chats', subtitle: 'Full-text history & tag manager', keywords: 'find history tags filter', icon: Search },
  { id: 'documents', label: 'Documents', subtitle: 'Upload PDFs & files for RAG', keywords: 'files pdf knowledge', icon: FileText },
  { id: 'analytics', label: 'Analytics', subtitle: 'Usage stats & token insights', keywords: 'metrics charts usage', icon: BarChart3 },
  { id: 'projects', label: 'Projects', subtitle: 'Custom system prompts & contexts', keywords: 'folders instructions', icon: FolderKanban },
  { id: 'workspaces', label: 'Workspaces', subtitle: 'Team spaces & collaboration', keywords: 'team shared', icon: Users },
  { id: 'agents', label: 'AI Agents', subtitle: 'Build autonomous multi-tool agents', keywords: 'bots workflows', icon: Bot },
  { id: 'research', label: 'AI Research', subtitle: 'Deep web research & citations', keywords: 'web sources report', icon: Globe },
  { id: 'data', label: 'Data Analysis', subtitle: 'CSV analysis, summaries & Q&A', keywords: 'spreadsheet charts sql', icon: Database },
  { id: 'code', label: 'Code Assistant', subtitle: 'Generate, debug & explain code', keywords: 'programming dev', icon: Code2 },
  { id: 'vision', label: 'Image Studio', subtitle: 'Generate & analyze images', keywords: 'art photo picture', icon: ImageIcon },
  { id: 'voice', label: 'Voice Assistant', subtitle: 'Transcribe audio & speech synthesis', keywords: 'audio mic tts', icon: Mic },
  { id: 'meetings', label: 'Meetings', subtitle: 'Summarize notes & action items', keywords: 'transcript summary', icon: CalendarDays },
  { id: 'education', label: 'AI Teacher', subtitle: 'Interactive tutor & explanations', keywords: 'learn study quiz', icon: GraduationCap },
  { id: 'models', label: 'AI Providers', subtitle: 'Configure Gemini, Groq, Cohere & more', keywords: 'api llm ollama openrouter', icon: Cpu },
  { id: 'admin', label: 'User Management', subtitle: 'Admin quotas & roles', keywords: 'users admin', icon: Shield, adminOnly: true },
  { id: 'settings', label: 'Settings', subtitle: 'Profile, memory, PWA & updates', keywords: 'preferences theme update', icon: Settings },
];

export function CommandPalette({
  open,
  onClose,
  conversations,
  onNewChat,
  onSelectConversation,
  onStartCompareMode,
}: CommandPaletteProps) {
  const { setActiveSection, theme, toggleTheme, userProfile } = useAppStore();
  const { getConversationTags } = useConversationTags(userProfile?.id ?? userProfile?.email);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = userProfile?.role === 'admin';

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 10);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'act-new-chat',
        group: 'Actions',
        label: 'New conversation',
        subtitle: 'Start a fresh ByteAI chat',
        keywords: 'create fresh prompt start',
        icon: Plus,
        run: () => {
          onNewChat();
          setActiveSection('chat');
          onClose();
        },
      },
      {
        id: 'act-compare',
        group: 'Actions',
        label: 'Compare two AI models',
        subtitle: 'Open side-by-side compare mode in Chat',
        keywords: 'side by side benchmark dual arena',
        icon: Columns2,
        run: () => {
          onStartCompareMode();
          onClose();
        },
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        subtitle: 'Toggle appearance immediately',
        keywords: 'dark light mode color appearance',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: 'act-tags',
        group: 'Actions',
        label: 'Browse & manage chat tags',
        subtitle: 'Filter chats by color-coded tags',
        keywords: 'folders colors labels organize',
        icon: Tag,
        run: () => {
          setActiveSection('search');
          onClose();
        },
      },
    ];

    const tools: PaletteItem[] = TOOL_ITEMS.filter((t) => !t.adminOnly || isAdmin).map((t) => ({
      id: `tool-${t.id}`,
      group: 'Tools & Views',
      label: t.label,
      subtitle: t.subtitle,
      keywords: t.keywords,
      icon: t.icon,
      run: () => {
        setActiveSection(t.id);
        onClose();
      },
    }));

    const convItems: PaletteItem[] = conversations.slice(0, 30).map((c) => {
      const cTags = getConversationTags(c.id);
      return {
        id: `conv-${c.id}`,
        group: 'Conversations',
        label: c.title || 'Untitled conversation',
        subtitle: cTags.length > 0 ? cTags.map((t) => t.name).join(' · ') : c.model,
        keywords: `${c.model} ${cTags.map((t) => t.name).join(' ')}`,
        icon: c.pinned ? Pin : MessageSquare,
        pinned: c.pinned,
        tagDots: cTags.map((t) => getTagColor(t.color).dot),
        run: () => {
          onSelectConversation(c.id);
          onClose();
        },
      };
    });

    const all = [...actions, ...tools, ...convItems];
    const q = query.trim().toLowerCase();
    if (!q) return [...actions, ...tools.slice(0, 8), ...convItems.slice(0, 6)];

    const terms = q.split(/\s+/);
    return all
      .filter((item) => {
        const hay = `${item.label} ${item.subtitle ?? ''} ${item.keywords ?? ''} ${item.group}`.toLowerCase();
        return terms.every((term) => hay.includes(term));
      })
      .slice(0, 24);
  }, [
    conversations,
    getConversationTags,
    isAdmin,
    onClose,
    onNewChat,
    onSelectConversation,
    onStartCompareMode,
    query,
    setActiveSection,
    theme,
    toggleTheme,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].run();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, items, activeIndex, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const grouped = items.reduce<Array<{ group: PaletteItem['group']; rows: Array<{ item: PaletteItem; index: number }> }>>(
    (acc, item, index) => {
      const existing = acc.find((g) => g.group === item.group);
      if (existing) {
        existing.rows.push({ item, index });
      } else {
        acc.push({ group: item.group, rows: [{ item, index }] });
      }
      return acc;
    },
    [],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-3 pt-[10vh] backdrop-blur-[2px] sm:pt-[14vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/[0.1] dark:bg-[#12101D]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-white/[0.08]">
          <Search className="h-4 w-4 shrink-0 text-[#7C5CFF] dark:text-[#A78BFA]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to any tool, action, chat, or tag..."
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 placeholder-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/[0.06] dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 sm:inline dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-slate-400">
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[56vh] overflow-y-auto p-2">
          {grouped.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching tools, actions, or conversations.
            </div>
          ) : (
            grouped.map(({ group, rows }) => (
              <div key={group} className="mb-2 last:mb-0">
                <p className="px-2.5 py-1 text-[10px] font-semibold tracking-[0.12em] text-slate-400 uppercase dark:text-slate-500">
                  {group}
                </p>
                <div className="space-y-0.5">
                  {rows.map(({ item, index }) => {
                    const Icon = item.icon;
                    const selected = index === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-idx={index}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={item.run}
                        className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                          selected
                            ? 'bg-[#7C5CFF]/15 text-[#6D28D9] dark:bg-[#7C5CFF]/20 dark:text-white'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                            selected
                              ? 'border-[#7C5CFF]/40 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#C4B5FD]'
                              : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-white/[0.07] dark:bg-[#191628] dark:text-slate-400'
                          }`}
                        >
                          <Icon className={`h-4 w-4 ${item.pinned ? 'fill-current' : ''}`} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold">{item.label}</span>
                            {item.tagDots && item.tagDots.length > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-1">
                                {item.tagDots.slice(0, 3).map((dot, i) => (
                                  <span key={i} className={`h-2 w-2 rounded-full ${dot}`} />
                                ))}
                              </span>
                            )}
                          </div>
                          {item.subtitle && (
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                        {selected && (
                          <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-[#7C5CFF] dark:text-[#A78BFA]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer hints */}
        <div className="hidden items-center justify-between border-t border-slate-200 px-4 py-2 text-[11px] text-slate-400 sm:flex dark:border-white/[0.07] dark:text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>Esc Close</span>
          </div>
          <span>Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}
