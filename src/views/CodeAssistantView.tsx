import React, { useState } from 'react';
import { Code2, Play } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import { SkeletonContentBlock } from '../components/Skeleton.tsx';

const MODES = [
  { id: 'generate', label: 'Generate' },
  { id: 'explain', label: 'Explain' },
  { id: 'debug', label: 'Debug' },
  { id: 'review', label: 'Review' },
  { id: 'refactor', label: 'Refactor' },
  { id: 'tests', label: 'Unit Tests' },
  { id: 'docs', label: 'Docs' },
] as const;

const LANGUAGES = ['TypeScript', 'Python', 'JavaScript', 'SQL', 'Go', 'Rust', 'Java', 'C++', 'Bash'];

export function CodeAssistantView() {
  const [mode, setMode] = useState<(typeof MODES)[number]['id']>('generate');
  const [language, setLanguage] = useState('TypeScript');
  const [prompt, setPrompt] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runAssist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/code/assist', {
        method: 'POST',
        body: JSON.stringify({ mode, language, prompt: prompt.trim(), code }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Code request failed.');
      setResult(data.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code assistant error.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Code Assistant</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate, debug, review, refactor, test, and document code across languages with deep reasoning.
        </p>
      </div>

      <form
        onSubmit={runAssist}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/70">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === m.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-[#141222] dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-[#0E0C18]"
          >
            {LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>

        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === 'generate'
              ? 'Describe what to build (e.g., Thread-safe token bucket rate limiter)...'
              : 'Describe the bug, review focus, or documentation goal...'
          }
          className="w-full rounded-lg border border-slate-300 bg-transparent px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
        />

        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          rows={7}
          placeholder="Optional: paste existing code here for explain, debug, review, refactor, tests, or docs..."
          className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#0E0C18]"
        />

        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            Arbitrary code is never executed directly on the server.
          </p>
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-5 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{loading ? 'Processing...' : `Run ${mode}`}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && <SkeletonContentBlock title="Processing code..." />}

      {!loading && result && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="mb-3 flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Code2 className="h-4 w-4 text-indigo-600 dark:text-[#A78BFA]" />
            <span>Result · {language} · {mode}</span>
          </div>
          <MarkdownRenderer content={result} />
          <ResultActionBar
            className="mt-4"
            title={`${language} ${mode}`}
            content={result}
            chatPromptPrefix={`Help me refine this ${language} code (${mode}):`}
            filename={`code-${language}-${mode}`}
          />
        </div>
      )}
    </div>
  );
}
