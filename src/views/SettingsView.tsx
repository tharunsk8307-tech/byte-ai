import React, { useEffect, useState } from 'react';
import {
  Trash2,
  Plus,
  Settings as SettingsIcon,
  Bell,
  Info,
  FileText,
  Sparkles,
  Shield,
  Save,
  Brain,
} from 'lucide-react';
import { authFetch, logOut } from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { AppUpdateSettingsCard } from '../components/AppUpdateBanner.tsx';
import type { MemoryItem } from '../types/app.ts';

interface NotificationPrefs {
  all: boolean;
  system: boolean;
  documents: boolean;
  ai: boolean;
  security: boolean;
}

const DEFAULT_NOTIFS: NotificationPrefs = {
  all: true,
  system: true,
  documents: true,
  ai: true,
  security: true,
};

function loadNotifPrefs(): NotificationPrefs {
  if (typeof window === 'undefined') return DEFAULT_NOTIFS;
  try {
    const raw = window.localStorage.getItem('byte-notifications');
    if (!raw) return DEFAULT_NOTIFS;
    return { ...DEFAULT_NOTIFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_NOTIFS;
  }
}

function ToggleSwitch({ checked, onChange, label }: { checked: boolean; onChange: (val: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
        checked ? 'bg-[#7C5CFF]' : 'bg-slate-300 dark:bg-white/[0.12]'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

export function SettingsView({ onProfileUpdated }: { onProfileUpdated: () => void }) {
  const { userProfile, theme, setTheme } = useAppStore();
  const [displayName, setDisplayName] = useState(userProfile?.displayName ?? '');
  const [defaultModel, setDefaultModel] = useState(userProfile?.defaultModel ?? 'gemini-helium');
  const [defaultThinkingLevel, setDefaultThinkingLevel] = useState(
    userProfile?.defaultThinkingLevel ?? 'high',
  );
  const [memoryEnabled, setMemoryEnabled] = useState(userProfile?.memoryEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [notifs, setNotifs] = useState<NotificationPrefs>(loadNotifPrefs);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [memText, setMemText] = useState('');
  const [memCat, setMemCat] = useState<'preference' | 'fact' | 'project' | 'context'>('preference');
  const [usage, setUsage] = useState<{
    totalInputTokens: number;
    totalOutputTokens: number;
    estimatedCostUsd: number;
    plan: string;
  } | null>(null);

  const [cohereConfigured, setCohereConfigured] = useState(false);
  const [openrouterConfigured, setOpenrouterConfigured] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState(false);
  const [ollamaConfigured, setOllamaConfigured] = useState(false);

  const updateNotif = (key: keyof NotificationPrefs, val: boolean) => {
    setNotifs((prev) => {
      let next: NotificationPrefs;
      if (key === 'all') {
        next = { all: val, system: val, documents: val, ai: val, security: val };
      } else {
        next = { ...prev, [key]: val };
        next.all = next.system && next.documents && next.ai && next.security;
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('byte-notifications', JSON.stringify(next));
      }
      return next;
    });
  };

  const loadExtras = async () => {
    const [mRes, uRes, modRes] = await Promise.all([
      authFetch('/api/v1/memories'),
      authFetch('/api/v1/usage/me'),
      authFetch('/api/v1/models'),
    ]);
    if (mRes.ok) setMemories((await mRes.json()).memories ?? []);
    if (uRes.ok) setUsage(await uRes.json());
    if (modRes.ok) {
      const modData = await modRes.json();
      setCohereConfigured(Boolean(modData.cohereConfigured));
      setOpenrouterConfigured(Boolean(modData.openrouterConfigured));
      setGroqConfigured(Boolean(modData.groqConfigured));
      setOllamaConfigured(Boolean(modData.ollamaConfigured));
    }
  };

  useEffect(() => {
    loadExtras().catch(() => {});
  }, []);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const res = await authFetch('/api/v1/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, defaultModel, defaultThinkingLevel, memoryEnabled }),
      });
      if (res.ok) {
        onProfileUpdated();
        setNotice('Settings saved.');
      }
    } finally {
      setSaving(false);
    }
  };

  const addMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memText.trim()) return;
    const res = await authFetch('/api/v1/memories', {
      method: 'POST',
      body: JSON.stringify({ category: memCat, content: memText.trim() }),
    });
    if (res.ok) {
      setMemText('');
      loadExtras();
    }
  };

  const toggleMemory = async (m: MemoryItem) => {
    await authFetch(`/api/v1/memories/${m.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !m.active }),
    });
    loadExtras();
  };

  const deleteMemory = async (id: number) => {
    await authFetch(`/api/v1/memories/${id}`, { method: 'DELETE' });
    loadExtras();
  };

  const deleteAccount = async () => {
    await authFetch('/api/v1/users/me', { method: 'DELETE' });
    await logOut();
  };

  const notifRows: Array<{
    key: keyof NotificationPrefs;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'all', title: 'All notifications', desc: 'Master switch for every notification category.', icon: Bell },
    { key: 'system', title: 'System notifications', desc: 'Important workspace updates and system messages.', icon: Info },
    { key: 'documents', title: 'Document notifications', desc: 'Document uploads, processing results and failures.', icon: FileText },
    { key: 'ai', title: 'AI notifications', desc: 'AI workspace and assistant-related updates.', icon: Sparkles },
    { key: 'security', title: 'Security notifications', desc: 'Account and security-related alerts.', icon: Shield },
  ];

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-100';

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-5 py-8 lg:px-8">
      {/* Header matching Settings screenshot */}
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
          <SettingsIcon className="h-5 w-5" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">
            Settings
          </h1>
          <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            Manage your ByteAI workspace preferences.
          </p>
        </div>
      </div>

      {/* Notifications Card matching screenshot */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="mb-5 flex items-center gap-3.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Bell className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Notifications</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Choose which updates ByteAI can send you.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50/70 dark:divide-white/[0.06] dark:border-white/[0.06] dark:bg-[#1A172B]/50">
          {notifRows.map((row) => {
            const Icon = row.icon;
            return (
              <div key={row.key} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#7C5CFF]/20 bg-[#7C5CFF]/12 text-[#7C5CFF] dark:text-[#A78BFA]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{row.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{row.desc}</p>
                  </div>
                </div>
                <ToggleSwitch
                  checked={notifs[row.key]}
                  onChange={(v) => updateNotif(row.key, v)}
                  label={row.title}
                />
              </div>
            );
          })}
        </div>

        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Save className="h-3.5 w-3.5 text-[#7C5CFF] dark:text-[#A78BFA]" />
          <span>Changes are saved automatically.</span>
        </p>
      </section>

      <PWAInstallButton variant="card" />
      <AppUpdateSettingsCard />

      {/* Account Preferences */}
      <form
        onSubmit={saveProfile}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]"
      >
        <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
          Account Preferences
        </h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Display Name</span>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={inputClass} />
          </label>
          <label className="block space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Appearance</span>
            <select value={theme} onChange={(e) => setTheme(e.target.value as 'dark' | 'light')} className={inputClass}>
              <option value="dark">Obsidian Dark mode</option>
              <option value="light">Light mode</option>
            </select>
          </label>
          <label className="block space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Default Model</span>
            <select value={defaultModel} onChange={(e) => setDefaultModel(e.target.value)} className={inputClass}>
              <optgroup label="Gemini">
                <option value="gemini-helium">Gemini Helium</option>
                <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
              </optgroup>
              <optgroup label={cohereConfigured ? 'Cohere' : 'Cohere (Add COHERE_API_KEY in Secrets)'}>
                <option value="command-a-03-2025" disabled={!cohereConfigured && defaultModel !== 'command-a-03-2025'}>
                  Command A (03-2025)
                </option>
                <option value="command-r-plus-08-2024" disabled={!cohereConfigured && defaultModel !== 'command-r-plus-08-2024'}>
                  Command R+ (08-2024)
                </option>
                <option value="command-r-08-2024" disabled={!cohereConfigured && defaultModel !== 'command-r-08-2024'}>
                  Command R (08-2024)
                </option>
                <option value="command-r7b-12-2024" disabled={!cohereConfigured && defaultModel !== 'command-r7b-12-2024'}>
                  Command R7B (12-2024)
                </option>
              </optgroup>
              <optgroup label={openrouterConfigured ? 'OpenRouter' : 'OpenRouter (Add OPENROUTER_API_KEY in Secrets)'}>
                <option value="meta-llama/llama-3.3-70b-instruct" disabled={!openrouterConfigured && defaultModel !== 'meta-llama/llama-3.3-70b-instruct'}>
                  Llama 3.3 70B Instruct
                </option>
                <option value="qwen/qwen-2.5-coder-32b-instruct" disabled={!openrouterConfigured && defaultModel !== 'qwen/qwen-2.5-coder-32b-instruct'}>
                  Qwen 2.5 Coder 32B
                </option>
                <option value="google/gemma-3-27b-it" disabled={!openrouterConfigured && defaultModel !== 'google/gemma-3-27b-it'}>
                  Gemma 3 27B
                </option>
              </optgroup>
              <optgroup label={groqConfigured ? 'Groq' : 'Groq (Add GROQ_API_KEY in Secrets)'}>
                <option value="openai/gpt-oss-20b" disabled={!groqConfigured && defaultModel !== 'openai/gpt-oss-20b'}>
                  GPT-OSS 20B
                </option>
              </optgroup>
              <optgroup label={ollamaConfigured ? 'Ollama Cloud' : 'Ollama Cloud (Add OLLAMA_API_KEY in Secrets)'}>
                <option value="gemma4:31b" disabled={!ollamaConfigured && defaultModel !== 'gemma4:31b'}>
                  Gemma 4 31B
                </option>
                <option value="kimi-k2.6" disabled={!ollamaConfigured && defaultModel !== 'kimi-k2.6'}>
                  Kimi K2.6
                </option>
                <option value="glm-5.3" disabled={!ollamaConfigured && defaultModel !== 'glm-5.3'}>
                  GLM 5.3
                </option>
                <option value="nemotron-3-super" disabled={!ollamaConfigured && defaultModel !== 'nemotron-3-super'}>
                  Nemotron 3 Super
                </option>
              </optgroup>
            </select>
          </label>
          <label className="block space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <span>Default Reasoning Depth</span>
            <select value={defaultThinkingLevel} onChange={(e) => setDefaultThinkingLevel(e.target.value)} className={inputClass}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="minimal">Minimal</option>
            </select>
          </label>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={memoryEnabled}
            onChange={(e) => setMemoryEnabled(e.target.checked)}
            className="rounded border-slate-300 text-[#7C5CFF]"
          />
          <span>Allow ByteAI to include active AI memories in conversations</span>
        </label>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-xs font-semibold text-white shadow-md shadow-[#7C5CFF]/25 hover:brightness-110 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
          {notice && <span className="text-xs text-emerald-500">{notice}</span>}
        </div>
      </form>

      {/* AI Memory Manager */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#A78BFA]">
            <Brain className="h-4 w-4" />
          </div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            User-Controlled AI Memory
          </h3>
        </div>

        <form onSubmit={addMemory} className="flex flex-col gap-2 sm:flex-row">
          <select
            value={memCat}
            onChange={(e) => setMemCat(e.target.value as 'preference' | 'fact' | 'project' | 'context')}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
          >
            <option value="preference">Preference</option>
            <option value="fact">Fact</option>
            <option value="project">Project</option>
            <option value="context">Context</option>
          </select>
          <input
            value={memText}
            onChange={(e) => setMemText(e.target.value)}
            placeholder="Add a preference (e.g., Prefer TypeScript and concise answers)"
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#7C5CFF] px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
          {memories.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">No memories stored yet.</p>
          ) : (
            memories.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 py-3">
                <label className="flex cursor-pointer items-center gap-3 text-sm">
                  <input type="checkbox" checked={m.active} onChange={() => toggleMemory(m)} />
                  <span className={m.active ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 line-through'}>
                    {m.content}
                    <span className="ml-2 text-xs text-slate-400">· {m.category}</span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => deleteMemory(m.id)}
                  aria-label="Delete memory"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Personal Usage */}
      {usage && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Personal Usage</h3>
          <div className="mt-4 grid grid-cols-2 gap-4 text-sm tabular-nums sm:grid-cols-4">
            <div>
              <p className="text-xs text-slate-500">Plan</p>
              <p className="mt-0.5 font-semibold capitalize text-slate-900 dark:text-white">{usage.plan}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Input Tokens</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {usage.totalInputTokens.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Output Tokens</p>
              <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                {usage.totalOutputTokens.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Est. Cost</p>
              <p className="mt-0.5 font-semibold text-[#7C5CFF] dark:text-[#A78BFA]">
                ${usage.estimatedCostUsd.toFixed(4)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Delete Account Data */}
      <div className="rounded-2xl border border-rose-200 bg-white p-6 dark:border-rose-500/30 dark:bg-[#141222]">
        <h3 className="font-display text-base font-bold text-rose-700 dark:text-rose-400">
          Delete Account Data
        </h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Remove your ByteAI profile and all associated conversations, documents, and memories from PostgreSQL.
        </p>
        {confirmingDelete ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={deleteAccount}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Confirm Permanent Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.1] dark:text-slate-300 dark:hover:bg-white/[0.05]"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="mt-4 rounded-xl border border-rose-300 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-950/40"
          >
            Delete My Account Data
          </button>
        )}
      </div>
    </div>
  );
}
