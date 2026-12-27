import React from 'react';
import { LayoutGrid, MessageSquare, Globe, FileText, Menu } from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';
import type { NavSection } from '../types/app.ts';

interface BottomTab {
  id: NavSection | 'more';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const TABS: BottomTab[] = [
  { id: 'overview', label: 'Home', icon: LayoutGrid },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'documents', label: 'Docs', icon: FileText },
  { id: 'more', label: 'More', icon: Menu },
];

export function MobileBottomNav() {
  const { activeSection, setActiveSection, mobileMenuOpen, setMobileMenuOpen } = useAppStore();

  return (
    <nav
      aria-label="Mobile navigation"
      className="no-print flex w-full min-w-0 max-w-full shrink-0 items-center justify-around border-t border-slate-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1 backdrop-blur-md lg:hidden dark:border-white/[0.06] dark:bg-[#0B0914]/95"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isMore = tab.id === 'more';
        const isActive = isMore ? mobileMenuOpen : activeSection === tab.id;

        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              if (isMore) {
                setMobileMenuOpen(true);
              } else {
                setActiveSection(tab.id as NavSection);
              }
            }}
            aria-current={isActive && !isMore ? 'page' : undefined}
            className={`relative flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition-colors ${
              isActive
                ? 'text-[#7C5CFF] dark:text-[#A78BFA]'
                : 'text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-white/[0.06]'
            }`}
          >
            {isActive && (
              <span className="absolute top-0.5 h-0.5 w-6 rounded-full bg-[#7C5CFF] dark:bg-[#A78BFA]" />
            )}
            <Icon className="h-[19px] w-[19px] shrink-0" />
            <span className="max-w-full truncate text-[10px] font-semibold leading-tight">
              {tab.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
