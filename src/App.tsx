import React, { Suspense, lazy, useEffect, useState, useCallback } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  authFetch,
  firebaseInitError,
  formatFirebaseAuthError,
  onLocalSessionChange,
  resolveGoogleRedirectResult,
} from './lib/firebase.ts';
import { useAppStore } from './store/useAppStore.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { MobileBottomNav } from './components/MobileBottomNav.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { AppUpdateBanner } from './components/AppUpdateBanner.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { SkeletonAppShell, SkeletonContentBlock } from './components/Skeleton.tsx';
import type { ChatMessage, Conversation, DocumentItem, ProjectItem } from './types/app.ts';

const MarkdownRenderer = lazy(() =>
  import('./components/MarkdownRenderer.tsx').then((m) => ({ default: m.MarkdownRenderer })),
);
const OverviewView = lazy(() =>
  import('./views/OverviewView.tsx').then((m) => ({ default: m.OverviewView })),
);
const AnalyticsView = lazy(() =>
  import('./views/AnalyticsView.tsx').then((m) => ({ default: m.AnalyticsView })),
);
const ChatView = lazy(() =>
  import('./views/ChatView.tsx').then((m) => ({ default: m.ChatView })),
);
const SearchChatsView = lazy(() =>
  import('./views/SearchChatsView.tsx').then((m) => ({ default: m.SearchChatsView })),
);
const DocumentsView = lazy(() =>
  import('./views/DocumentsView.tsx').then((m) => ({ default: m.DocumentsView })),
);
const AgentsView = lazy(() =>
  import('./views/AgentsView.tsx').then((m) => ({ default: m.AgentsView })),
);
const ModelsView = lazy(() =>
  import('./views/ModelsView.tsx').then((m) => ({ default: m.ModelsView })),
);
const ResearchView = lazy(() =>
  import('./views/ResearchView.tsx').then((m) => ({ default: m.ResearchView })),
);
const DataAnalysisView = lazy(() =>
  import('./views/DataAnalysisView.tsx').then((m) => ({ default: m.DataAnalysisView })),
);
const CodeAssistantView = lazy(() =>
  import('./views/CodeAssistantView.tsx').then((m) => ({ default: m.CodeAssistantView })),
);
const VisionView = lazy(() =>
  import('./views/VisionView.tsx').then((m) => ({ default: m.VisionView })),
);
const VoiceView = lazy(() =>
  import('./views/VoiceView.tsx').then((m) => ({ default: m.VoiceView })),
);
const MeetingsView = lazy(() =>
  import('./views/MeetingsView.tsx').then((m) => ({ default: m.MeetingsView })),
);
const EducationView = lazy(() =>
  import('./views/EducationView.tsx').then((m) => ({ default: m.EducationView })),
);
const ProjectsView = lazy(() =>
  import('./views/ProjectsView.tsx').then((m) => ({ default: m.ProjectsView })),
);
const WorkspacesView = lazy(() =>
  import('./views/WorkspacesView.tsx').then((m) => ({ default: m.WorkspacesView })),
);
const AdminView = lazy(() =>
  import('./views/AdminView.tsx').then((m) => ({ default: m.AdminView })),
);
const SettingsView = lazy(() =>
  import('./views/SettingsView.tsx').then((m) => ({ default: m.SettingsView })),
);

function SharedConversationPage({ token }: { token: string }) {
  const [data, setData] = useState<{
    conversation: { title: string; model: string; createdAt: string };
    messages: Array<{ id: number; role: string; content: string; createdAt: string }>;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/v1/shared/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Not found');
        setData(j);
      })
      .catch((e) => setError(e.message));
  }, [token]);

  return (
    <div className="byte-ambient-bg min-h-screen px-4 py-10 text-slate-900 dark:text-slate-100">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="border-b border-slate-200 pb-4 dark:border-white/[0.08]">
          <p className="text-xs font-semibold tracking-wider text-[#7C5CFF] dark:text-[#A78BFA]">
            ByteAI · Shared conversation
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold">
            {data?.conversation.title ?? (error ? 'Unavailable' : 'Loading...')}
          </h1>
        </div>
        {error && <p className="text-sm text-rose-500">{error}</p>}
        {!data && !error && <SkeletonContentBlock title="Loading shared conversation..." />}
        {data?.messages.map((m) => (
          <div
            key={m.id}
            className={
              m.role === 'user'
                ? 'ml-auto max-w-[85%] rounded-2xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-4 py-3 text-sm text-white'
                : 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.08] dark:bg-[#141222]'
            }
          >
            {m.role === 'user' ? (
              m.content
            ) : (
              <Suspense fallback={<SkeletonContentBlock title="Formatting message..." />}>
                <MarkdownRenderer content={m.content} />
              </Suspense>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const {
    theme,
    activeSection,
    setActiveSection,
    activeConversationId,
    setActiveConversationId,
    setUserProfile,
    setSelectedModel,
    setThinkingLevel,
    setActiveProjectId,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setCompareModeRequested,
  } = useAppStore();

  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [localSessionActive, setLocalSessionActive] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);

  const sharedToken = new URLSearchParams(window.location.search).get('shared');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useAppStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen]);

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    const finishReady = () => {
      if (!settled && !cancelled) {
        settled = true;
        setAuthReady(true);
      }
    };

    const unsubLocal = onLocalSessionChange((active) => {
      setLocalSessionActive(active);
      if (active) {
        setAuthError(null);
        finishReady();
      }
    });

    if (!auth) {
      finishReady();
      return () => {
        cancelled = true;
        unsubLocal();
      };
    }

    const timeoutId = window.setTimeout(finishReady, 5000);

    void resolveGoogleRedirectResult().then(({ user, error }) => {
      if (cancelled) return;
      if (user) {
        setFirebaseUser(user);
        setAuthError(null);
      } else if (error) {
        setAuthError(error);
      }
    });

    const unsub = onAuthStateChanged(
      auth,
      (u) => {
        setFirebaseUser(u);
        if (u) setAuthError(null);
        window.clearTimeout(timeoutId);
        finishReady();
      },
      (err) => {
        console.error('Firebase auth state error:', err);
        setAuthError(formatFirebaseAuthError(err));
        window.clearTimeout(timeoutId);
        finishReady();
      },
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      unsub();
      unsubLocal();
    };
  }, []);

  const isAuthenticated = Boolean(firebaseUser || localSessionActive);

  const loadBootstrapData = useCallback(async () => {
    if (!isAuthenticated) return;
    const [meRes, convRes, docRes, projRes] = await Promise.all([
      authFetch('/api/v1/users/me'),
      authFetch('/api/v1/conversations'),
      authFetch('/api/v1/documents'),
      authFetch('/api/v1/projects'),
    ]);
    if (meRes.ok) {
      const meData = await meRes.json();
      setUserProfile(meData.user);
      if (meData.user?.defaultModel) setSelectedModel(meData.user.defaultModel);
      if (meData.user?.defaultThinkingLevel) {
        setThinkingLevel(meData.user.defaultThinkingLevel);
      }
      setBootstrapError(null);
    } else {
      const body = await meRes.json().catch(() => ({}));
      setBootstrapError(
        (body as { error?: string }).error || `Account sync failed (HTTP ${meRes.status}).`,
      );
    }
    if (convRes.ok) setConversations((await convRes.json()).conversations ?? []);
    if (docRes.ok) setDocuments((await docRes.json()).documents ?? []);
    if (projRes.ok) setProjects((await projRes.json()).projects ?? []);
  }, [isAuthenticated, setUserProfile, setSelectedModel, setThinkingLevel]);

  const refreshConversations = useCallback(async () => {
    const res = await authFetch('/api/v1/conversations');
    if (res.ok) setConversations((await res.json()).conversations ?? []);
  }, []);

  const refreshDocuments = useCallback(async () => {
    const res = await authFetch('/api/v1/documents');
    if (res.ok) setDocuments((await res.json()).documents ?? []);
  }, []);

  const refreshProjects = useCallback(async () => {
    const res = await authFetch('/api/v1/projects');
    if (res.ok) setProjects((await res.json()).projects ?? []);
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      loadBootstrapData().catch((e) => {
        console.error('Initial data load failed:', e);
        setBootstrapError(e instanceof Error ? e.message : 'Unable to load your workspace data.');
      });
    } else {
      setBootstrapError(null);
      setUserProfile(null);
      setConversations([]);
      setMessages([]);
      setDocuments([]);
      setProjects([]);
      setActiveConversationId(null);
    }
  }, [isAuthenticated, loadBootstrapData, setUserProfile, setActiveConversationId]);

  const openConversation = async (id: number) => {
    setActiveConversationId(id);
    setActiveSection('chat');
    try {
      const res = await authFetch(`/api/v1/conversations/${id}`);
      const data = await res.json();
      if (res.ok) {
        setMessages(data.messages ?? []);
      }
    } catch {
      // handled silently
    }
  };

  const handleNewChat = () => {
    setActiveConversationId(null);
    setMessages([]);
  };

  const handleDeleteConversation = async (id: number) => {
    await authFetch(`/api/v1/conversations/${id}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
      setMessages([]);
    }
  };

  const handleTogglePin = async (conv: Conversation) => {
    const nextPinned = !conv.pinned;
    setConversations((prev) =>
      prev
        .map((c) => (c.id === conv.id ? { ...c, pinned: nextPinned } : c))
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        }),
    );
    const res = await authFetch(`/api/v1/conversations/${conv.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ pinned: nextPinned }),
    });
    if (!res.ok) {
      void refreshConversations();
    }
  };

  if (sharedToken) {
    return <SharedConversationPage token={sharedToken} />;
  }

  if (!authReady) {
    return <SkeletonAppShell />;
  }

  if (!isAuthenticated) {
    return (
      <>
        {firebaseInitError && (
          <div
            role="alert"
            className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl border border-amber-500/40 bg-[#1B160C]/95 px-4 py-3 text-xs text-amber-200 shadow-lg"
          >
            Google sign-in is unavailable ({firebaseInitError}). You can still sign in with your username or email and password.
          </div>
        )}
        <AuthScreen
          initialError={authError}
          onLocalAuthSuccess={(user) => {
            setAuthError(null);
            setUserProfile(user);
            if (user.defaultModel) setSelectedModel(user.defaultModel);
            if (user.defaultThinkingLevel) {
              setThinkingLevel(user.defaultThinkingLevel as 'high' | 'medium' | 'low' | 'minimal');
            }
            setLocalSessionActive(true);
          }}
        />
      </>
    );
  }

  const activeConversation = conversations.find((c) => c.id === activeConversationId) ?? null;

  return (
    <div className="byte-ambient-bg flex h-screen w-full overflow-hidden text-slate-900 dark:text-slate-100">
      <Sidebar
        conversations={conversations}
        onNewChat={handleNewChat}
        onSelectConversation={openConversation}
        onDeleteConversation={handleDeleteConversation}
        onTogglePin={handleTogglePin}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {activeSection !== 'chat' && (
          <TopBar
            conversations={conversations}
            documents={documents}
            onSelectConversation={openConversation}
          />
        )}

        <main className="min-h-0 min-w-0 max-w-full flex-1 overflow-y-auto">
          {bootstrapError && (
            <div
              role="alert"
              className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-xs text-rose-100"
            >
              <span>{bootstrapError}</span>
              <button
                type="button"
                onClick={() => void loadBootstrapData().catch((e) => setBootstrapError(e instanceof Error ? e.message : 'Retry failed.'))}
                className="shrink-0 rounded-lg bg-rose-500/25 px-3 py-1 font-semibold hover:bg-rose-500/40"
              >
                Retry
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div className="mx-auto max-w-4xl p-4 sm:p-8">
                <SkeletonContentBlock title="Loading view..." />
              </div>
            }
          >
            {activeSection === 'overview' && (
              <OverviewView
                conversations={conversations}
                documents={documents}
                onNewChat={handleNewChat}
                onSelectConversation={openConversation}
              />
            )}
            {activeSection === 'analytics' && <AnalyticsView />}
            {activeSection === 'chat' && (
              <ChatView
                activeConversation={activeConversation}
                messages={messages}
                setMessages={setMessages}
                onConversationCreated={(conv) => {
                  setConversations((prev) => [conv, ...prev.filter((x) => x.id !== conv.id)]);
                }}
                onRefreshConversations={refreshConversations}
                onNewChat={handleNewChat}
                onTogglePin={handleTogglePin}
                documents={documents}
                projects={projects}
              />
            )}
            {activeSection === 'search' && (
              <SearchChatsView
                conversations={conversations}
                onOpenConversation={openConversation}
              />
            )}
            {activeSection === 'documents' && (
              <DocumentsView documents={documents} onRefresh={refreshDocuments} />
            )}
            {activeSection === 'agents' && <AgentsView />}
            {activeSection === 'models' && <ModelsView />}
            {activeSection === 'research' && <ResearchView />}
            {activeSection === 'data' && <DataAnalysisView />}
            {activeSection === 'code' && <CodeAssistantView />}
            {activeSection === 'vision' && <VisionView />}
            {activeSection === 'voice' && <VoiceView />}
            {activeSection === 'meetings' && <MeetingsView />}
            {activeSection === 'education' && <EducationView />}
            {activeSection === 'projects' && (
              <ProjectsView
                projects={projects}
                onRefresh={refreshProjects}
                onStartChatWithProject={(projectId) => {
                  setActiveProjectId(projectId);
                  handleNewChat();
                  setActiveSection('chat');
                }}
              />
            )}
            {activeSection === 'workspaces' && <WorkspacesView />}
            {activeSection === 'admin' && <AdminView />}
            {activeSection === 'settings' && (
              <SettingsView onProfileUpdated={() => loadBootstrapData()} />
            )}
          </Suspense>
        </main>

        <MobileBottomNav />
      </div>
      <OfflineIndicator />
      <AppUpdateBanner />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        conversations={conversations}
        onNewChat={handleNewChat}
        onSelectConversation={openConversation}
        onStartCompareMode={() => {
          setCompareModeRequested(true);
          setActiveSection('chat');
        }}
      />
    </div>
  );
}
