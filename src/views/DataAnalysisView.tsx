import React, { useEffect, useRef, useState } from 'react';
import { Upload, Trash2, BarChart3, Send } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import type { DatasetItem } from '../types/app.ts';

export function DataAnalysisView() {
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [selected, setSelected] = useState<DatasetItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const [chartCol, setChartCol] = useState('');
  const [labelCol, setLabelCol] = useState('');
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);

  const selectDataset = (ds: DatasetItem | null) => {
    setSelected(ds);
    setAnswer(null);
    if (ds) {
      const numCol = ds.columns.find((c) => c.type === 'numeric')?.name ?? '';
      const catCol = ds.columns.find((c) => c.type !== 'numeric')?.name ?? ds.columns[0]?.name ?? '';
      setChartCol(numCol);
      setLabelCol(catCol);
    }
  };

  useEffect(() => {
    authFetch('/api/v1/datasets')
      .then((r) => r.json())
      .then((d) => {
        const list: DatasetItem[] = d.datasets ?? [];
        setDatasets(list);
        if (list.length) selectDataset(list[0]);
      })
      .catch(() => {});
  }, []);

  const uploadCsv = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/v1/datasets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'CSV upload failed.');
      setDatasets((prev) => [data.dataset, ...prev]);
      selectDataset(data.dataset);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const askQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !question.trim()) return;
    setAsking(true);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/datasets/${selected.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({ question: question.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setAnswer(data.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAsking(false);
    }
  };

  const deleteDataset = async (id: number) => {
    await authFetch(`/api/v1/datasets/${id}`, { method: 'DELETE' });
    const next = datasets.filter((d) => d.id !== id);
    setDatasets(next);
    if (selected?.id === id) selectDataset(next[0] ?? null);
  };

  const numericCols = selected?.columns.filter((c) => c.type === 'numeric') ?? [];
  const chartData = (selected?.sampleRows ?? []).slice(0, 20).map((row, idx) => ({
    label: String(row[labelCol] ?? `Row ${idx + 1}`).slice(0, 18),
    value: Number(row[chartCol] ?? 0),
  }));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Data Analysis</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload CSV datasets for statistical profiling, interactive charts, and AI-guided insights.
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{uploading ? 'Profiling...' : 'Upload CSV'}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadCsv(f);
            e.target.value = '';
          }}
        />
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {datasets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-[#141222]">
          <BarChart3 className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
            Upload a CSV file to start analyzing
          </p>
          <p className="mt-1 text-xs text-slate-500">
            ByteAI computes min, max, mean, median, nulls, and unique values automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Dataset Switcher */}
          <div className="flex flex-wrap gap-2">
            {datasets.map((ds) => (
              <div
                key={ds.id}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                  selected?.id === ds.id
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-[#7C5CFF]/15 dark:text-indigo-200'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-white/[0.07] dark:bg-[#141222] dark:text-slate-300'
                }`}
              >
                <button type="button" onClick={() => selectDataset(ds)} className="font-medium">
                  {ds.name} ({ds.rowCount} rows)
                </button>
                <button
                  type="button"
                  onClick={() => deleteDataset(ds.id)}
                  aria-label="Delete dataset"
                  className="text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>

          {selected && (
            <>
              {/* Column Stats Table */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]">
                <div className="border-b border-slate-200 px-5 py-3 dark:border-white/[0.07]">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Column Profile · {selected.filename}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 dark:bg-[#0E0C18] dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Column</th>
                        <th className="px-4 py-2.5 font-medium">Type</th>
                        <th className="px-4 py-2.5 text-right font-medium">Unique</th>
                        <th className="px-4 py-2.5 text-right font-medium">Nulls</th>
                        <th className="px-4 py-2.5 text-right font-medium">Min</th>
                        <th className="px-4 py-2.5 text-right font-medium">Mean</th>
                        <th className="px-4 py-2.5 text-right font-medium">Median</th>
                        <th className="px-4 py-2.5 text-right font-medium">Max</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums dark:divide-white/[0.06]">
                      {selected.columns.map((c) => (
                        <tr key={c.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">{c.name}</td>
                          <td className="px-4 py-2 text-slate-500">{c.type}</td>
                          <td className="px-4 py-2 text-right">{c.uniqueCount}</td>
                          <td className="px-4 py-2 text-right">{c.nullCount}</td>
                          <td className="px-4 py-2 text-right">{c.min ?? '—'}</td>
                          <td className="px-4 py-2 text-right">{c.mean ?? '—'}</td>
                          <td className="px-4 py-2 text-right">{c.median ?? '—'}</td>
                          <td className="px-4 py-2 text-right">{c.max ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Interactive Chart */}
              {numericCols.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Interactive Visualization
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        value={labelCol}
                        onChange={(e) => setLabelCol(e.target.value)}
                        className="rounded-md border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-700 dark:bg-[#0E0C18]"
                      >
                        {selected.columns.map((c) => (
                          <option key={c.name} value={c.name}>
                            X: {c.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={chartCol}
                        onChange={(e) => setChartCol(e.target.value)}
                        className="rounded-md border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-700 dark:bg-[#0E0C18]"
                      >
                        {numericCols.map((c) => (
                          <option key={c.name} value={c.name}>
                            Y: {c.name}
                          </option>
                        ))}
                      </select>
                      <div className="inline-flex rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
                        <button
                          type="button"
                          onClick={() => setChartType('bar')}
                          className={`rounded px-2.5 py-1 ${chartType === 'bar' ? 'bg-white text-slate-900 shadow-sm dark:bg-[#141222] dark:text-white' : 'text-slate-500'}`}
                        >
                          Bar
                        </button>
                        <button
                          type="button"
                          onClick={() => setChartType('line')}
                          className={`rounded px-2.5 py-1 ${chartType === 'line' ? 'bg-white text-slate-900 shadow-sm dark:bg-[#141222] dark:text-white' : 'text-slate-500'}`}
                        >
                          Line
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {chartType === 'bar' ? (
                        <BarChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                          <Tooltip />
                          <Bar dataKey="value" fill="#6366f1" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      ) : (
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="value" stroke="#22d3ee" strokeWidth={2} />
                        </LineChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* AI Summary & Q&A */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222] space-y-4">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">AI Statistical Assessment</h3>
                <MarkdownRenderer content={selected.analysisSummary} />
                <ResultActionBar
                  title={`Analysis: ${selected.name}`}
                  content={selected.analysisSummary}
                  chatPromptPrefix={`Let's dive deeper into this dataset analysis for "${selected.name}":`}
                  filename={`analysis-${selected.name}`}
                />

                <form onSubmit={askQuestion} className="flex gap-2 border-t border-slate-200 pt-4 dark:border-white/[0.07]">
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a question about trends, anomalies, or distributions..."
                    className="flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
                  />
                  <button
                    type="submit"
                    disabled={asking || !question.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{asking ? 'Analyzing...' : 'Ask'}</span>
                  </button>
                </form>

                {answer && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-white/[0.07] dark:bg-[#0E0C18]">
                    <MarkdownRenderer content={answer} />
                    <ResultActionBar
                      className="mt-3"
                      title={`Data Q&A: ${selected.name}`}
                      content={answer}
                      chatPromptPrefix={`Follow up on this finding from "${selected.name}":`}
                      filename={`qa-${selected.name}`}
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
