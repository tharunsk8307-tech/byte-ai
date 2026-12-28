import React, { useEffect, useState } from 'react';
import { GraduationCap, Trash2, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import type { StudyItem } from '../types/app.ts';

interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface Flashcard {
  front: string;
  back: string;
}

export function EducationView() {
  const [items, setItems] = useState<StudyItem[]>([]);
  const [selected, setSelected] = useState<StudyItem | null>(null);
  const [topic, setTopic] = useState('');
  const [kind, setKind] = useState<'explanation' | 'quiz' | 'flashcards' | 'plan'>('explanation');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});

  useEffect(() => {
    authFetch('/api/v1/education')
      .then((r) => r.json())
      .then((d) => {
        const list: StudyItem[] = d.items ?? [];
        setItems(list);
        if (list.length) setSelected(list[0]);
      })
      .catch(() => {});
  }, []);

  const selectItem = (it: StudyItem | null) => {
    setSelected(it);
    setAnswers({});
    setQuizSubmitted(false);
    setFlipped({});
  };

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/education/generate', {
        method: 'POST',
        body: JSON.stringify({ topic: topic.trim(), kind, level }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate study material.');
      setItems((prev) => [data.item, ...prev]);
      selectItem(data.item);
      setTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const submitQuiz = async () => {
    if (!selected) return;
    const qs = (selected.content.questions as QuizQuestion[] | undefined) ?? [];
    if (qs.length === 0) return;
    let correct = 0;
    qs.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) correct += 1;
    });
    const score = Math.round((correct / qs.length) * 100);
    setQuizSubmitted(true);
    const res = await authFetch(`/api/v1/education/${selected.id}/score`, {
      method: 'PATCH',
      body: JSON.stringify({ score }),
    });
    const data = await res.json();
    if (res.ok && data.item) {
      setItems((prev) => prev.map((it) => (it.id === selected.id ? data.item : it)));
      setSelected(data.item);
    }
  };

  const removeItem = async (id: number) => {
    await authFetch(`/api/v1/education/${id}`, { method: 'DELETE' });
    const next = items.filter((it) => it.id !== id);
    setItems(next);
    if (selected?.id === id) selectItem(next[0] ?? null);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">AI Teacher</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate structured explanations, interactive MCQ quizzes with score tracking, flashcards, and 7-day study plans.
        </p>
      </div>

      <form
        onSubmit={generate}
        className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row dark:border-white/[0.07] dark:bg-[#141222]"
      >
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Topic (e.g., PostgreSQL B-Tree vs HNSW indexing)"
          className="flex-1 rounded-lg border border-slate-300 bg-transparent px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
        />
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as 'explanation' | 'quiz' | 'flashcards' | 'plan')}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0E0C18]"
        >
          <option value="explanation">Explanation</option>
          <option value="quiz">MCQ Quiz</option>
          <option value="flashcards">Flashcards</option>
          <option value="plan">7-Day Plan</option>
        </select>
        <select
          value={level}
          onChange={(e) => setLevel(e.target.value as 'beginner' | 'intermediate' | 'advanced')}
          className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700 dark:bg-[#0E0C18]"
        >
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
        <button
          type="submit"
          disabled={loading || !topic.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#7C5CFF] px-5 py-2 text-sm font-medium text-white hover:brightness-110 disabled:opacity-40 dark:bg-[#7C5CFF]"
        >
          <GraduationCap className="h-4 w-4" />
          <span>{loading ? 'Creating...' : 'Generate'}</span>
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4">
          <h3 className="text-xs font-semibold text-slate-500">Study Library ({items.length})</h3>
          {items.map((it) => (
            <div
              key={it.id}
              onClick={() => selectItem(it)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && selectItem(it)}
              className={`cursor-pointer rounded-xl border p-3.5 ${
                selected?.id === it.id
                  ? 'border-indigo-500 bg-indigo-50/70 dark:bg-[#7C5CFF]/10'
                  : 'border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{it.topic}</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeItem(it.id);
                  }}
                  aria-label="Delete study item"
                  className="rounded p-1 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {it.kind}
                {it.score !== null ? ` · Best score ${it.score}%` : ''} ·{' '}
                {new Date(it.createdAt).toLocaleDateString()}
              </p>
            </div>
          ))}
        </div>

        <div className="lg:col-span-8">
          {!selected ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-white/[0.07] dark:bg-[#141222]">
              Enter a topic above to generate interactive study notes, quizzes, flashcards, or plans.
            </div>
          ) : selected.kind === 'quiz' ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-white/[0.07]">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Quiz: {selected.topic}
                </h3>
                {selected.score !== null && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 tabular-nums dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Score: {selected.score}%
                  </span>
                )}
              </div>
              {((selected.content.questions as QuizQuestion[]) ?? []).map((q, qIdx) => (
                <div key={qIdx} className="space-y-2 border-b border-slate-100 pb-4 last:border-0 dark:border-white/[0.07]/70">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {qIdx + 1}. {q.question}
                  </p>
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => {
                      const chosen = answers[qIdx] === oIdx;
                      const isCorrect = oIdx === q.correctIndex;
                      let cls =
                        'border-slate-200 hover:bg-slate-50 dark:border-white/[0.07] dark:hover:bg-slate-800/50';
                      if (quizSubmitted && isCorrect) {
                        cls = 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
                      } else if (quizSubmitted && chosen && !isCorrect) {
                        cls = 'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200';
                      } else if (chosen) {
                        cls = 'border-indigo-500 bg-indigo-50 dark:bg-[#7C5CFF]/15';
                      }
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          disabled={quizSubmitted}
                          onClick={() => setAnswers((p) => ({ ...p, [qIdx]: oIdx }))}
                          className={`block w-full rounded-lg border px-3.5 py-2 text-left text-xs transition-colors ${cls}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {quizSubmitted && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">{q.explanation}</p>
                  )}
                </div>
              ))}
              {!quizSubmitted && (
                <button
                  type="button"
                  onClick={submitQuiz}
                  className="rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110"
                >
                  Check Answers
                </button>
              )}
            </div>
          ) : selected.kind === 'flashcards' ? (
            <div className="space-y-4">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Flashcards: {selected.topic}
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {((selected.content.cards as Flashcard[]) ?? []).map((card, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setFlipped((p) => ({ ...p, [idx]: !p[idx] }))}
                    className="flex min-h-[150px] flex-col items-start justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-indigo-400 dark:border-white/[0.07] dark:bg-[#141222]"
                  >
                    <span className="text-[11px] font-medium text-slate-400">
                      {flipped[idx] ? 'Answer' : 'Prompt'} · Click to flip
                    </span>
                    <p className="mt-2 text-sm text-slate-900 dark:text-slate-100">
                      {flipped[idx] ? card.back : card.front}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <h3 className="mb-4 font-display text-lg font-semibold text-slate-900 dark:text-white">
                {selected.topic}
              </h3>
              <MarkdownRenderer content={String(selected.content.markdown ?? '')} />
              <ResultActionBar
                className="mt-4"
                title={selected.topic}
                content={String(selected.content.markdown ?? '')}
                chatPromptPrefix={`Quiz me or explain more about "${selected.topic}":`}
                filename={`study-${selected.topic}`}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
