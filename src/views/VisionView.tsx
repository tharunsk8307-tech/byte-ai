import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Eye,
  Image as ImageIcon,
  Sparkles,
  Copy,
  Check,
  Wand2,
  Trash2,
  History,
  Lightbulb,
  Layers,
  Download,
  Square,
  Lock,
  X,
  RefreshCw,
} from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { Skeleton, SkeletonContentBlock } from '../components/Skeleton.tsx';

type StudioTab = 'prompt' | 'analyze';
type AspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4' | '21:9';
type DetailLevel = 'concise' | 'balanced' | 'ultra';

interface GeneratedPromptResult {
  id: string;
  idea: string;
  shortTitle: string;
  mainPrompt: string;
  negativePrompt: string;
  tips: string[];
  variations: Array<{ label: string; prompt: string }>;
  aspectRatio: AspectRatio;
  style: string;
  lighting: string;
  mood: string;
  createdAt: string;
}

const STYLE_OPTIONS = [
  'Photorealistic',
  'Cinematic',
  'Digital Art',
  'Anime',
  '3D Render',
  'Oil Painting',
  'Minimalist',
  'Cyberpunk',
];

const LIGHTING_OPTIONS = [
  'Golden Hour',
  'Studio Softbox',
  'Neon Glow',
  'Dramatic Rim',
  'Natural Daylight',
  'Moody Fog',
];

const MOOD_OPTIONS = ['Cinematic', 'Epic', 'Calm', 'Warm', 'Futuristic', 'Editorial', 'Whimsical'];

const ASPECT_OPTIONS: AspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4', '21:9'];

const STARTER_IDEAS = [
  'Futuristic rainy neon street in Tokyo with glowing holographic signs',
  'Minimalist luxury watch product shot on dark obsidian stone',
  'Cozy timber cabin overlooking a snowy alpine lake at sunrise',
  'Stylized friendly robot barista pouring latte art in a sunlit cafe',
];

const HISTORY_KEY = 'byteai-image-prompt-history';

function loadPromptHistory(): GeneratedPromptResult[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function VisionView() {
  const [activeTab, setActiveTab] = useState<StudioTab>('prompt');

  // AI Image Prompt Builder state
  const [idea, setIdea] = useState('');
  const [style, setStyle] = useState('Photorealistic');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [lighting, setLighting] = useState('Golden Hour');
  const [mood, setMood] = useState('Cinematic');
  const [detailLevel, setDetailLevel] = useState<DetailLevel>('balanced');
  const [includeNegative, setIncludeNegative] = useState(true);
  const [promptLoading, setPromptLoading] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [promptResult, setPromptResult] = useState<GeneratedPromptResult | null>(null);
  const [history, setHistory] = useState<GeneratedPromptResult[]>(() => loadPromptHistory());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Cloudflare Workers AI image generation state
  interface CfModelOption {
    id: string;
    label: string;
    defaultSteps: number;
    minSteps: number;
    maxSteps: number;
    supportsNegativePrompt: boolean;
    supportsDimensions: boolean;
  }
  const [cfConfigured, setCfConfigured] = useState<boolean | null>(null);
  const [cfModels, setCfModels] = useState<CfModelOption[]>([
    {
      id: '@cf/black-forest-labs/flux-1-schnell',
      label: 'FLUX.1 Schnell (Fast & Sharp)',
      defaultSteps: 4,
      minSteps: 1,
      maxSteps: 8,
      supportsNegativePrompt: false,
      supportsDimensions: false,
    },
  ]);
  const [cfModel, setCfModel] = useState('@cf/black-forest-labs/flux-1-schnell');
  const [cfSteps, setCfSteps] = useState(4);
  const [cfBusy, setCfBusy] = useState(false);
  const [cfElapsedSec, setCfElapsedSec] = useState(0);
  const [cfError, setCfError] = useState<string | null>(null);
  const [cfImage, setCfImage] = useState<{
    url: string;
    model: string;
    modelLabel: string;
    mimeType: string;
    width: number;
    height: number;
    durationMs: number;
    prompt: string;
  } | null>(null);
  const cfAbortRef = useRef<AbortController | null>(null);
  const cfTimerRef = useRef<number | null>(null);

  // Vision Analyze state
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mode, setMode] = useState<'qa' | 'ocr' | 'caption' | 'document' | 'reverse-prompt'>('qa');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  useEffect(() => {
    let active = true;
    authFetch('/api/v1/vision/cloudflare/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setCfConfigured(Boolean(data.configured));
        if (Array.isArray(data.models) && data.models.length > 0) {
          setCfModels(data.models);
          const first = data.models[0] as CfModelOption;
          setCfModel((curr) => (data.models.some((m: CfModelOption) => m.id === curr) ? curr : first.id));
          setCfSteps(first.defaultSteps);
        }
      })
      .catch(() => {
        if (active) setCfConfigured(false);
      });
    return () => {
      active = false;
      cfAbortRef.current?.abort();
      if (cfTimerRef.current) window.clearInterval(cfTimerRef.current);
    };
  }, []);

  const clearCfTimer = () => {
    if (cfTimerRef.current) {
      window.clearInterval(cfTimerRef.current);
      cfTimerRef.current = null;
    }
  };

  const stopCfGeneration = () => {
    cfAbortRef.current?.abort();
    cfAbortRef.current = null;
    clearCfTimer();
    setCfBusy(false);
  };

  const activeCfModel = cfModels.find((m) => m.id === cfModel) ?? cfModels[0];

  const getCfStepChoices = (m: CfModelOption): Array<{ value: number; label: string }> => {
    if (m.maxSteps <= 8) {
      return [
        { value: 2, label: '2 steps (Instant)' },
        { value: 4, label: '4 steps (Balanced)' },
        { value: 6, label: '6 steps (Crisp)' },
        { value: 8, label: '8 steps (Max)' },
      ].filter((s) => s.value >= m.minSteps && s.value <= m.maxSteps);
    }
    return [
      { value: 4, label: '4 steps (Ultra-fast)' },
      { value: 8, label: '8 steps (Fast)' },
      { value: 12, label: '12 steps (Balanced)' },
      { value: 16, label: '16 steps (Crisp)' },
      { value: 20, label: '20 steps (High detail)' },
    ].filter((s) => s.value >= m.minSteps && s.value <= m.maxSteps);
  };

  const handleCfModelChange = (nextModelId: string) => {
    setCfModel(nextModelId);
    const nextSpec = cfModels.find((m) => m.id === nextModelId);
    if (nextSpec) {
      setCfSteps(nextSpec.defaultSteps);
    }
  };

  const generateWithCloudflare = async () => {
    const usePrompt = (promptResult?.mainPrompt ?? idea).trim();
    const useNegative = (promptResult?.negativePrompt ?? '').trim();
    const useRatio = promptResult?.aspectRatio ?? aspectRatio;
    const useModelSpec = activeCfModel;

    if (usePrompt.length < 3) {
      setCfError('Enter or generate a prompt first before rendering an image.');
      return;
    }

    stopCfGeneration();
    const controller = new AbortController();
    cfAbortRef.current = controller;
    setCfBusy(true);
    setCfError(null);
    setCfImage(null);
    setCfElapsedSec(0);

    const startedAt = Date.now();
    cfTimerRef.current = window.setInterval(() => {
      setCfElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);

    try {
      const res = await authFetch('/api/v1/vision/cloudflare/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: usePrompt,
          negativePrompt: useModelSpec.supportsNegativePrompt && useNegative ? useNegative : undefined,
          aspectRatio: useRatio,
          steps: cfSteps,
          model: useModelSpec.id,
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate image with Cloudflare Workers AI.');
      }
      if (!controller.signal.aborted) {
        setCfImage({
          url: String(data.imageUrl),
          model: String(data.model || useModelSpec.id),
          modelLabel: useModelSpec.label,
          mimeType: String(data.mimeType || 'image/jpeg'),
          width: Number(data.width || 1024),
          height: Number(data.height || 1024),
          durationMs: Number(data.durationMs || Date.now() - startedAt),
          prompt: usePrompt,
        });
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setCfError(err instanceof Error ? err.message : 'Cloudflare image generation failed.');
    } finally {
      if (cfAbortRef.current === controller) {
        cfAbortRef.current = null;
        clearCfTimer();
        setCfBusy(false);
      }
    }
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const generatePrompt = async (e?: React.FormEvent, overrideIdea?: string) => {
    if (e) e.preventDefault();
    const targetIdea = (overrideIdea ?? idea).trim();
    if (targetIdea.length < 3) {
      setPromptError('Enter a short description of the image (at least 3 characters).');
      return;
    }
    setPromptLoading(true);
    setPromptError(null);
    try {
      const res = await authFetch('/api/v1/vision/generate-prompt', {
        method: 'POST',
        body: JSON.stringify({
          idea: targetIdea,
          style,
          aspectRatio,
          lighting,
          mood,
          detailLevel,
          includeNegative,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate image prompt.');

      const entry: GeneratedPromptResult = {
        id: `${Date.now()}`,
        idea: targetIdea,
        shortTitle: data.shortTitle || targetIdea.slice(0, 48),
        mainPrompt: data.mainPrompt,
        negativePrompt: data.negativePrompt || '',
        tips: Array.isArray(data.tips) ? data.tips : [],
        variations: Array.isArray(data.variations) ? data.variations : [],
        aspectRatio: data.aspectRatio || aspectRatio,
        style: data.style || style,
        lighting: data.lighting || lighting,
        mood: data.mood || mood,
        createdAt: new Date().toISOString(),
      };
      setPromptResult(entry);
      setHistory((prev) => [entry, ...prev].slice(0, 12));
    } catch (err) {
      setPromptError(err instanceof Error ? err.message : 'Could not generate image prompt.');
    } finally {
      setPromptLoading(false);
    }
  };

  const removeHistoryItem = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (promptResult?.id === id) setPromptResult(null);
  };

  const handleFile = (f: File) => {
    setFile(f);
    setResult(null);
    setError(null);
    const url = URL.createObjectURL(f);
    setPreviewUrl(url);
  };

  const analyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const form = new FormData();
      form.append('image', file);
      form.append('mode', mode);
      if (prompt.trim()) form.append('prompt', prompt.trim());

      const res = await fetch('/api/v1/vision/analyze', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vision analysis failed.');
      setResult(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vision request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Vision &amp; Image Studio
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Craft detailed AI image prompts or analyze uploaded visuals with OCR, Q&amp;A, and image-to-prompt.
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-white/[0.08] dark:bg-[#141222]">
          <button
            type="button"
            onClick={() => setActiveTab('prompt')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'prompt'
                ? 'bg-[#7C5CFF] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>AI Image Prompt</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analyze')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'analyze'
                ? 'bg-[#7C5CFF] text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Analyze Image</span>
          </button>
        </div>
      </div>

      {activeTab === 'prompt' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Prompt Builder Form */}
          <form onSubmit={(e) => generatePrompt(e)} className="space-y-4 lg:col-span-5">
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Describe your image idea
                </label>
                <textarea
                  value={idea}
                  onChange={(e) => setIdea(e.target.value)}
                  rows={4}
                  placeholder="e.g., A serene floating library above misty clouds with warm lanterns and golden sunlight..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 placeholder-slate-400 focus:border-[#7C5CFF] focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/20 dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-100 dark:placeholder-slate-500"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {STARTER_IDEAS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => setIdea(starter)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[11px] text-slate-600 transition-colors hover:border-[#7C5CFF]/40 hover:text-[#7C5CFF] dark:border-white/[0.07] dark:bg-[#1A172B] dark:text-slate-400 dark:hover:text-[#C4B5FD]"
                    >
                      {starter.length > 38 ? `${starter.slice(0, 38)}…` : starter}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Art Style</p>
                <div className="flex flex-wrap gap-1.5">
                  {STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setStyle(opt)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        style === opt
                          ? 'border-[#7C5CFF] bg-[#7C5CFF]/15 text-[#6D28D9] dark:text-[#C4B5FD]'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-400'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Lighting
                  </label>
                  <select
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                  >
                    {LIGHTING_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Mood
                  </label>
                  <select
                    value={mood}
                    onChange={(e) => setMood(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                  >
                    {MOOD_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Aspect Ratio
                  </label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                  >
                    {ASPECT_OPTIONS.map((ar) => (
                      <option key={ar} value={ar}>
                        {ar}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Detail Level
                  </label>
                  <select
                    value={detailLevel}
                    onChange={(e) => setDetailLevel(e.target.value as DetailLevel)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                  >
                    <option value="concise">Concise</option>
                    <option value="balanced">Balanced</option>
                    <option value="ultra">Ultra-Detailed</option>
                  </select>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeNegative}
                  onChange={(e) => setIncludeNegative(e.target.checked)}
                  className="rounded border-slate-300 text-[#7C5CFF]"
                />
                <span>Include negative prompt (what to avoid)</span>
              </label>

              <button
                type="submit"
                disabled={promptLoading || idea.trim().length < 3}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#7C5CFF]/25 transition-all hover:brightness-110 disabled:opacity-45"
              >
                <Wand2 className="h-4 w-4" />
                <span>{promptLoading ? 'Crafting prompt...' : 'Generate AI Image Prompt'}</span>
              </button>
            </div>

            {history.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.07] dark:bg-[#141222]">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <History className="h-3.5 w-3.5 text-[#7C5CFF] dark:text-[#A78BFA]" />
                  <span>Recent Prompts ({history.length})</span>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => setPromptResult(item)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && setPromptResult(item)}
                      className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                        promptResult?.id === item.id
                          ? 'border-[#7C5CFF]/50 bg-[#7C5CFF]/10'
                          : 'border-slate-200/80 bg-slate-50/70 hover:border-[#7C5CFF]/30 dark:border-white/[0.06] dark:bg-[#0E0C18]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {item.shortTitle}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {item.style} · {item.aspectRatio}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Delete prompt"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeHistoryItem(item.id);
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>

          {/* Generated Prompt Output */}
          <div className="space-y-4 lg:col-span-7">
            {promptError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {promptError}
              </div>
            )}

            {promptLoading ? (
              <SkeletonContentBlock title="Crafting AI image prompt..." />
            ) : promptResult ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7C5CFF] dark:text-[#A78BFA]">
                        Master Prompt · {promptResult.style} · {promptResult.aspectRatio}
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white">
                        {promptResult.shortTitle}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText('main', promptResult.mainPrompt)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#7C5CFF]/35 bg-[#7C5CFF]/10 px-3 py-1.5 text-xs font-semibold text-[#6D28D9] transition-colors hover:bg-[#7C5CFF]/20 dark:text-[#C4B5FD]"
                    >
                      {copiedId === 'main' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedId === 'main' ? 'Copied' : 'Copy prompt'}</span>
                    </button>
                  </div>

                  <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:border-white/[0.06] dark:bg-[#0E0C18] dark:text-slate-100">
                    {promptResult.mainPrompt}
                  </div>

                {promptResult.negativePrompt && (
                    <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-white/[0.06] dark:bg-[#0E0C18]/70">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Negative Prompt
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText('neg', promptResult.negativePrompt)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
                        >
                          {copiedId === 'neg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedId === 'neg' ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{promptResult.negativePrompt}</p>
                    </div>
                  )}

                  {/* Cloudflare Workers AI Render Controls */}
                  <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/[0.07]">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={cfModel}
                          onChange={(e) => handleCfModelChange(e.target.value)}
                          aria-label="Select Cloudflare Workers AI model"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                        >
                          {cfModels.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={cfSteps}
                          onChange={(e) => setCfSteps(Number(e.target.value))}
                          aria-label="Select generation steps"
                          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-200"
                        >
                          {getCfStepChoices(activeCfModel).map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {cfBusy ? (
                        <button
                          type="button"
                          onClick={stopCfGeneration}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          <Square className="h-3.5 w-3.5" />
                          <span>Cancel</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={generateWithCloudflare}
                          disabled={cfConfigured === false}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-orange-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#7C5CFF]/25 hover:brightness-110 disabled:opacity-45"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span>Generate Image (Cloudflare AI)</span>
                        </button>
                      )}
                    </div>

                    {cfConfigured === false && (
                      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in Settings &gt; Secrets to enable Cloudflare Workers AI image generation.
                        </span>
                      </p>
                    )}

                    {cfError && (
                      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/35 dark:text-amber-100">
                        <div className="flex items-start justify-between gap-2">
                          <p className="leading-relaxed">{cfError}</p>
                          <button
                            type="button"
                            onClick={() => setCfError(null)}
                            aria-label="Dismiss message"
                            className="shrink-0 rounded-lg p-1 text-amber-700 hover:bg-amber-200/70 dark:text-amber-300 dark:hover:bg-amber-500/20"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={generateWithCloudflare}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#141222] dark:text-amber-200 dark:hover:bg-amber-500/20"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCfError(null)}
                            className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-amber-800 hover:underline dark:text-amber-300"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    )}

                    {cfBusy && (
                      <div className="mt-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-medium">
                            Generating with Cloudflare Workers AI ({cfElapsedSec}s)...
                          </span>
                          <span className="tabular-nums text-[#7C5CFF] dark:text-[#A78BFA]">
                            {activeCfModel.label}
                          </span>
                        </div>
                        <Skeleton className="h-64 w-full rounded-2xl" />
                      </div>
                    )}

                    {!cfBusy && cfImage && (
                      <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-white/[0.07] dark:bg-[#0E0C18]">
                        <img
                          src={cfImage.url}
                          alt={cfImage.prompt.slice(0, 120)}
                          className="mx-auto max-h-[420px] w-full rounded-xl object-contain"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            Model: <strong className="text-slate-700 dark:text-slate-200">{cfImage.modelLabel}</strong>
                            {` · ${cfImage.width}×${cfImage.height} · ${(cfImage.durationMs / 1000).toFixed(1)}s`}
                          </span>
                          <a
                            href={cfImage.url}
                            download={`byteai-cloudflare-image.${cfImage.mimeType === 'image/png' ? 'png' : cfImage.mimeType === 'image/webp' ? 'webp' : 'jpg'}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#7C5CFF]/35 bg-[#7C5CFF]/10 px-2.5 py-1 font-semibold text-[#6D28D9] hover:bg-[#7C5CFF]/20 dark:text-[#C4B5FD]"
                          >
                            <Download className="h-3 w-3" />
                            <span>Download</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {promptResult.variations.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                    <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Layers className="h-4 w-4 text-[#7C5CFF] dark:text-[#A78BFA]" />
                      <span>Creative Variations</span>
                    </div>
                    <div className="space-y-3">
                      {promptResult.variations.map((v, idx) => {
                        const key = `var-${idx}`;
                        return (
                          <div
                            key={key}
                            className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-white/[0.06] dark:bg-[#0E0C18]"
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {v.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => copyText(key, v.prompt)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
                              >
                                {copiedId === key ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                <span>{copiedId === key ? 'Copied' : 'Copy'}</span>
                              </button>
                            </div>
                            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{v.prompt}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {promptResult.tips.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                    <div className="mb-2.5 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Lightbulb className="h-4 w-4 text-amber-500" />
                      <span>Prompt Tips</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                      {promptResult.tips.map((tip, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#7C5CFF]" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-white/[0.1] dark:bg-[#141222]/70">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
                  <Wand2 className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold text-slate-900 dark:text-white">
                  Ready to craft your prompt
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Describe any scene on the left, pick a style and lighting preset, and ByteAI will generate a detailed master prompt, negative prompt, and creative variations.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div
              onClick={() => inputRef.current?.click()}
              className="flex min-h-[260px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-2xl border border-dashed border-slate-300 bg-white p-4 text-center transition-colors hover:border-[#7C5CFF] dark:border-white/[0.12] dark:bg-[#141222]"
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Uploaded visual preview"
                  className="max-h-72 w-full rounded-xl object-contain"
                />
              ) : (
                <>
                  <ImageIcon className="h-8 w-8 text-slate-400" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                    Click to upload image
                  </p>
                  <p className="mt-1 text-xs text-slate-500">PNG, JPEG, WebP, or GIF</p>
                </>
              )}
            </div>
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
            {file && (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/[0.1] dark:text-slate-200 dark:hover:bg-white/[0.06]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Replace Image ({file.name})</span>
              </button>
            )}
          </div>

          <form onSubmit={analyze} className="space-y-4 lg:col-span-7">
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-[#0E0C18]">
                {[
                  { id: 'qa', label: 'Visual Q&A' },
                  { id: 'reverse-prompt', label: 'Image → Prompt' },
                  { id: 'ocr', label: 'OCR Extract' },
                  { id: 'caption', label: 'Caption' },
                  { id: 'document', label: 'Chart / Doc' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() =>
                      setMode(tab.id as 'qa' | 'ocr' | 'caption' | 'document' | 'reverse-prompt')
                    }
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                      mode === tab.id
                        ? 'bg-[#7C5CFF] text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder={
                  mode === 'reverse-prompt'
                    ? 'Optional guidance (e.g., Focus on camera lens, film grain, and lighting style)...'
                    : 'Optional custom instruction (e.g., Extract all invoice line items as a Markdown table)...'
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0E0C18] dark:text-slate-100"
              />

              <button
                type="submit"
                disabled={!file || loading}
                className="inline-flex items-center gap-2 rounded-xl bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-40"
              >
                <Eye className="h-4 w-4" />
                <span>
                  {loading
                    ? 'Analyzing image...'
                    : mode === 'reverse-prompt'
                      ? 'Extract AI Prompt'
                      : 'Analyze Image'}
                </span>
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </div>
            )}

            {loading && <SkeletonContentBlock title="Analyzing image..." />}

            {!loading && result && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                <MarkdownRenderer content={result} />
              </div>
            )}
          </form>
        </div>
      )}
    </div>
  );
}
