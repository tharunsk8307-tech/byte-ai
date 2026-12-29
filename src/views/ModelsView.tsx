import React, { useCallback, useEffect, useState } from 'react';
import {
  Cpu,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Activity,
  Sparkles,
  RefreshCw,
  Wifi,
  Star,
  Lock,
  Server,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { SkeletonModelCards } from '../components/Skeleton.tsx';
import type { ModelItem, ProviderConfigItem } from '../types/app.ts';

interface ProviderCardDef {
  id: string;
  name: string;
  category: string;
  description: string;
  enabled: boolean;
  secretLabel: string;
  secretEnv?: string;
  defaultModel: string;
  availableModels: string[];
  accent: string;
}

export function ModelsView() {
  const [models, setModels] = useState<ModelItem[]>([]);
  const [providers, setProviders] = useState<ProviderConfigItem[]>([]);
  const [cohereConfigured, setCohereConfigured] = useState(false);
  const [openrouterConfigured, setOpenrouterConfigured] = useState(false);
  const [groqConfigured, setGroqConfigured] = useState(false);
  const [ollamaConfigured, setOllamaConfigured] = useState(false);
  const [cloudflareConfigured, setCloudflareConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'cohere' | 'openrouter' | 'groq' | 'ollama-cloud' | 'self-hosted'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [checkNotes, setCheckNotes] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<'ollama' | 'compatible'>('ollama');
  const [baseUrl, setBaseUrl] = useState('http://localhost:11434');
  const [defaultModel, setDefaultModel] = useState('llama3.3:70b');
  const [notes, setNotes] = useState('');

  const loadModels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/v1/models');
      const data = await res.json();
      if (res.ok) {
        setModels(data.models ?? []);
        setProviders(data.customProviders ?? []);
        setCohereConfigured(Boolean(data.cohereConfigured));
        setOpenrouterConfigured(Boolean(data.openrouterConfigured));
        setGroqConfigured(Boolean(data.groqConfigured));
        setOllamaConfigured(Boolean(data.ollamaConfigured));
        setCloudflareConfigured(Boolean(data.cloudflareConfigured));
      }
    } catch {
      setError('Could not load model catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  const addProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await authFetch('/api/v1/providers', {
        method: 'POST',
        body: JSON.stringify({ name, providerType, baseUrl, defaultModel, notes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save provider.');
      setProviders((prev) => [data.provider, ...prev]);
      setShowAdd(false);
      setName('');
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save endpoint.');
    }
  };

  const checkProvider = async (id: number) => {
    setCheckNotes((p) => ({ ...p, [id]: 'Checking endpoint...' }));
    try {
      const res = await authFetch(`/api/v1/providers/${id}/check`, { method: 'POST' });
      const data = await res.json();
      setCheckNotes((p) => ({ ...p, [id]: data.note || 'Check completed.' }));
    } catch {
      setCheckNotes((p) => ({ ...p, [id]: 'Could not probe endpoint.' }));
    }
  };

  const removeProvider = async (id: number) => {
    await authFetch(`/api/v1/providers/${id}`, { method: 'DELETE' });
    setProviders((prev) => prev.filter((p) => p.id !== id));
  };

  const providerCards: ProviderCardDef[] = [
    {
      id: 'gemini',
      name: 'Google Gemini',
      category: 'Cloud AI',
      description: "Google's fast multimodal chat, reasoning, embeddings, and speech models.",
      enabled: true,
      secretLabel: 'Managed server-side',
      secretEnv: 'GEMINI_API_KEY',
      defaultModel: 'gemini-helium',
      availableModels: ['gemini-helium', 'gemini-3.5-flash-lite'],
      accent: 'bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]',
    },
    {
      id: 'groq',
      name: 'Groq',
      category: 'Cloud AI',
      description: 'Ultra-low-latency inference running GPT-OSS 20B.',
      enabled: groqConfigured,
      secretLabel: groqConfigured ? 'API key configured' : 'Secret required',
      secretEnv: 'GROQ_API_KEY',
      defaultModel: 'openai/gpt-oss-20b',
      availableModels: ['openai/gpt-oss-20b'],
      accent: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    },
    {
      id: 'cohere',
      name: 'Cohere',
      category: 'Cloud AI',
      description: 'Enterprise-ready Command family models for chat and grounded writing.',
      enabled: cohereConfigured,
      secretLabel: cohereConfigured ? 'API key configured' : 'Secret required',
      secretEnv: 'COHERE_API_KEY',
      defaultModel: 'command-a-03-2025',
      availableModels: ['command-a-03-2025', 'command-r-plus-08-2024', 'command-r-08-2024', 'command-r7b-12-2024'],
      accent: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      category: 'Cloud AI',
      description: 'Unified routing to Llama, Qwen Coder, and Gemma models.',
      enabled: openrouterConfigured,
      secretLabel: openrouterConfigured ? 'API key configured' : 'Secret required',
      secretEnv: 'OPENROUTER_API_KEY',
      defaultModel: 'meta-llama/llama-3.3-70b-instruct',
      availableModels: [
        'meta-llama/llama-3.3-70b-instruct',
        'qwen/qwen-2.5-coder-32b-instruct',
        'google/gemma-3-27b-it',
      ],
      accent: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    },
    {
      id: 'ollama-cloud',
      name: 'Ollama Cloud',
      category: 'Cloud AI',
      description: 'Hosted open-weight models served via Ollama Cloud.',
      enabled: ollamaConfigured,
      secretLabel: ollamaConfigured ? 'API key configured' : 'Secret required',
      secretEnv: 'OLLAMA_API_KEY',
      defaultModel: 'gemma4:31b',
      availableModels: ['gemma4:31b', 'kimi-k2.6', 'glm-5.3', 'nemotron-3-super'],
      accent: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
    },
    {
      id: 'cloudflare',
      name: 'Cloudflare Workers AI',
      category: 'Image Generation',
      description: 'Fast serverless edge image generation for ByteAI Vision & Image Studio.',
      enabled: cloudflareConfigured,
      secretLabel: cloudflareConfigured ? 'API token configured' : 'Secrets required',
      secretEnv: 'CLOUDFLARE_API_TOKEN',
      defaultModel: '@cf/black-forest-labs/flux-1-schnell',
      availableModels: [
        '@cf/black-forest-labs/flux-1-schnell',
        '@cf/bytedance/stable-diffusion-xl-lightning',
        '@cf/stabilityai/stable-diffusion-xl-base-1.0',
        '@cf/lykon/dreamshaper-8-lcm',
      ],
      accent: 'bg-orange-500/15 text-orange-600 dark:text-orange-400',
    },
    {
      id: 'ollama-local',
      name: 'Self-Hosted Ollama',
      category: 'Local AI',
      description: 'Run open-source AI models locally on your own machine or GPU server.',
      enabled: providers.some((p) => p.enabled),
      secretLabel: 'No API key required',
      defaultModel: 'llama3.3:70b',
      availableModels: ['llama3.3:70b', 'qwen2.5-coder:32b', 'deepseek-r1:14b', 'gemma3:12b', 'mistral:7b'],
      accent: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    },
  ];

  const enabledProvidersCount = providerCards.filter((p) => p.enabled).length;

  const filtered = models.filter((m) => {
    if (filter === 'active') return m.status === 'active';
    if (filter === 'cohere') return m.provider === 'cohere';
    if (filter === 'openrouter') return m.provider === 'openrouter';
    if (filter === 'groq') return m.provider === 'groq';
    if (filter === 'ollama-cloud') return m.provider === 'ollama-cloud';
    if (filter === 'self-hosted') return m.tier === 'self-hosted';
    return true;
  });

  return (
    <div className="mx-auto max-w-[1320px] space-y-7 px-5 py-7 lg:px-10">
      {/* Header matching AI Provider Management screenshot in cohesive dark mode */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">
              AI Provider Management
            </h1>
            <p className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
              Configure, monitor and manage your server-side AI integrations.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadModels}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-white/[0.08] dark:bg-[#141222] dark:text-slate-200 dark:hover:bg-white/[0.06]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#7C5CFF]/25 hover:brightness-110"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showAdd ? 'Cancel' : 'Add Local Endpoint'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Providers</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
              {providerCards.length}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Wifi className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Enabled Providers</p>
            <p className="font-display text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
              {enabledProvidersCount}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <Star className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Default Provider</p>
            <p className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Google Gemini
            </p>
          </div>
        </div>
      </div>

      {/* Add Local Endpoint Form */}
      {showAdd && (
        <form
          onSubmit={addProvider}
          className="space-y-4 rounded-2xl border border-[#7C5CFF]/30 bg-white p-6 dark:bg-[#141222]"
        >
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Configure Self-Hosted or Compatible Endpoint
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Display name (e.g., Office GPU Ollama)"
              required
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
            />
            <select
              value={providerType}
              onChange={(e) => setProviderType(e.target.value as 'ollama' | 'compatible')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
            >
              <option value="ollama">Ollama</option>
              <option value="compatible">OpenAI-Compatible Local</option>
            </select>
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="Base URL (e.g., http://localhost:11434)"
              required
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
            />
            <input
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              placeholder="Model tag (e.g., llama3.3:70b)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
            />
          </div>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional deployment notes (GPU, region, internal network)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-white"
          />
          <button
            type="submit"
            className="rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-xs font-semibold text-white hover:brightness-110"
          >
            Save Endpoint Configuration
          </button>
        </form>
      )}

      {/* Connected AI Providers Grid (NO browser API key inputs — secure server secret status) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Connected AI Providers
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              API keys are stored securely in server-side Secrets — never exposed to the browser.
            </p>
          </div>
          <span className="rounded-xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/15 px-3 py-1 text-xs font-semibold text-[#6D28D9] dark:text-[#C4B5FD]">
            {providerCards.length} providers
          </span>
        </div>

        {loading && models.length === 0 ? (
          <SkeletonModelCards count={4} />
        ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {providerCards.map((card) => (
            <div
              key={card.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]"
            >
              <div className="flex items-start gap-3.5">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.accent}`}>
                  {card.id === 'ollama-local' ? <Server className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    {card.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{card.category}</p>
                </div>
              </div>

              <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">{card.description}</p>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-y border-slate-200 py-3 dark:border-white/[0.06]">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    card.enabled
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : 'bg-slate-200/70 text-slate-600 dark:bg-white/[0.06] dark:text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${card.enabled ? 'bg-emerald-400' : 'bg-slate-400'}`}
                  />
                  {card.enabled ? 'Enabled' : card.id === 'ollama-local' ? 'Not configured' : 'Disabled'}
                </span>

                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Lock className="h-3.5 w-3.5" />
                  {card.secretLabel}
                </span>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                {card.secretEnv && (
                  <div>
                    <p className="mb-1 font-semibold text-slate-700 dark:text-slate-300">Server Secret</p>
                    <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-600 dark:border-white/[0.06] dark:bg-[#0E0C18] dark:text-slate-300">
                      <span>{card.secretEnv}</span>
                      <span className={card.enabled ? 'text-emerald-500' : 'text-amber-500'}>
                        {card.enabled ? 'Active' : 'Add in Settings > Secrets'}
                      </span>
                    </div>
                  </div>
                )}

                <div>
                  <p className="mb-1 font-semibold text-slate-700 dark:text-slate-300">Default Model</p>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-800 dark:border-white/[0.06] dark:bg-[#0E0C18] dark:text-slate-200">
                    {card.defaultModel}
                  </div>
                </div>

                <div>
                  <p className="mb-1 font-semibold text-slate-700 dark:text-slate-300">Available Models</p>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-600 dark:border-white/[0.06] dark:bg-[#0E0C18] dark:text-slate-300">
                    {card.availableModels.join('\n')}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
        )}
      </section>

      {/* Filterable Model Catalog */}
      <section className="space-y-4">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.07] dark:bg-[#141222]">
          {[
            { id: 'all', label: 'All Models' },
            { id: 'active', label: 'Active Now' },
            { id: 'cohere', label: 'Cohere' },
            { id: 'openrouter', label: 'OpenRouter' },
            { id: 'groq', label: 'Groq' },
            { id: 'ollama-cloud', label: 'Ollama Cloud' },
            { id: 'self-hosted', label: 'Self-Hosted' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() =>
                setFilter(
                  tab.id as 'all' | 'active' | 'cohere' | 'openrouter' | 'groq' | 'ollama-cloud' | 'self-hosted',
                )
              }
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-[#7C5CFF] text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((m) => (
            <div
              key={m.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <Cpu className="h-4 w-4 text-[#7C5CFF] dark:text-[#A78BFA]" />
                    <span>{m.name}</span>
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {m.provider} · {m.contextWindow} · {m.thinkingSupported ? 'Thinking supported' : 'Standard'}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-medium ${
                    m.status === 'active'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {m.status === 'active' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5" />
                  )}
                  {m.status === 'active'
                    ? 'Ready'
                    : m.tier === 'external-key'
                      ? 'Secret needed'
                      : 'Self-host'}
                </span>
              </div>
              <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">{m.description}</p>
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-500">{m.capabilities.join(' · ')}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Saved Custom Endpoints */}
      <section className="space-y-3">
        <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
          Saved Custom Endpoints ({providers.length})
        </h3>
        {providers.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-500 dark:border-white/[0.07] dark:bg-[#141222] dark:text-slate-400">
            No custom Ollama or compatible endpoints saved yet. Click &quot;Add Local Endpoint&quot; above when deploying self-hosted models.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#141222]">
            {providers.map((p) => (
              <div key={p.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{p.name}</p>
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    {p.providerType} · {p.baseUrl} {p.defaultModel ? `· ${p.defaultModel}` : ''}
                  </p>
                  {checkNotes[p.id] && (
                    <p className="mt-1 text-xs text-[#7C5CFF] dark:text-[#A78BFA]">{checkNotes[p.id]}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => checkProvider(p.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.08] dark:text-slate-200 dark:hover:bg-white/[0.06]"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    <span>Check</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeProvider(p.id)}
                    aria-label="Remove endpoint"
                    className="rounded-xl p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
