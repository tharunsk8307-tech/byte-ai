import { create } from 'zustand';
import type { NavSection, UserProfile } from '../types/app.ts';

interface AppState {
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  setTheme: (theme: 'dark' | 'light') => void;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  activeConversationId: number | null;
  setActiveConversationId: (id: number | null) => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  thinkingLevel: 'high' | 'medium' | 'low' | 'minimal';
  setThinkingLevel: (level: 'high' | 'medium' | 'low' | 'minimal') => void;
  useWebSearch: boolean;
  setUseWebSearch: (val: boolean) => void;
  useMemory: boolean;
  setUseMemory: (val: boolean) => void;
  attachedDocIds: number[];
  setAttachedDocIds: (ids: number[]) => void;
  activeProjectId: number | null;
  setActiveProjectId: (id: number | null) => void;
  userProfile: UserProfile | null;
  setUserProfile: (profile: UserProfile | null) => void;
  pendingChatDraft: string | null;
  setPendingChatDraft: (draft: string | null) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  compareModeRequested: boolean;
  setCompareModeRequested: (val: boolean) => void;
}

function readStoredTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = window.localStorage.getItem('byte-theme');
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage may be blocked in restricted mobile WebViews or private browsing
  }
  return 'dark';
}

function writeStoredTheme(theme: 'dark' | 'light'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem('byte-theme', theme);
  } catch {
    // Ignore storage write errors
  }
}

export const useAppStore = create<AppState>((set) => ({
  theme: readStoredTheme(),
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark';
      writeStoredTheme(next);
      return { theme: next };
    }),
  setTheme: (theme) => {
    writeStoredTheme(theme);
    set({ theme });
  },
  sidebarOpen: true,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  mobileMenuOpen: false,
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  activeSection: 'overview',
  setActiveSection: (activeSection) => set({ activeSection, mobileMenuOpen: false }),
  activeConversationId: null,
  setActiveConversationId: (activeConversationId) => set({ activeConversationId }),
  selectedModel: 'gemini-3.5-flash-lite',
  setSelectedModel: (selectedModel) => set({ selectedModel }),
  thinkingLevel: 'minimal',
  setThinkingLevel: (thinkingLevel) => set({ thinkingLevel }),
  useWebSearch: false,
  setUseWebSearch: (useWebSearch) => set({ useWebSearch }),
  useMemory: true,
  setUseMemory: (useMemory) => set({ useMemory }),
  attachedDocIds: [],
  setAttachedDocIds: (attachedDocIds) => set({ attachedDocIds }),
  activeProjectId: null,
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  userProfile: null,
  setUserProfile: (userProfile) => set({ userProfile }),
  pendingChatDraft: null,
  setPendingChatDraft: (pendingChatDraft) => set({ pendingChatDraft }),
  commandPaletteOpen: false,
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  compareModeRequested: false,
  setCompareModeRequested: (compareModeRequested) => set({ compareModeRequested }),
}));
