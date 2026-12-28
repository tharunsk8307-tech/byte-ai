import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, Upload, Printer, Trash2 } from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import type { MeetingItem } from '../types/app.ts';

export function MeetingsView() {
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [selected, setSelected] = useState<MeetingItem | null>(null);
  const [title, setTitle] = useState('');
  const [transcript, setTranscript] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    authFetch('/api/v1/meetings')
      .then((r) => r.json())
      .then((d) => {
        const list: MeetingItem[] = d.meetings ?? [];
        setMeetings(list);
        if (list.length) setSelected(list[0]);
      })
      .catch(() => {});
  }, []);

  const processMeeting = async (audioFile?: File) => {
    setLoading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const form = new FormData();
      form.append('title', title.trim() || audioFile?.name || 'Meeting Notes');
      if (audioFile) {
        form.append('audio', audioFile);
      } else {
        form.append('transcript', transcript);
      }

      const res = await fetch('/api/v1/meetings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Meeting processing failed.');
      setMeetings((prev) => [data.meeting, ...prev]);
      setSelected(data.meeting);
      setTitle('');
      setTranscript('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Processing failed.');
    } finally {
      setLoading(false);
    }
  };

  const removeMeeting = async (id: number) => {
    await authFetch(`/api/v1/meetings/${id}`, { method: 'DELETE' });
    const next = meetings.filter((m) => m.id !== id);
    setMeetings(next);
    if (selected?.id === id) setSelected(next[0] ?? null);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Meeting Assistant
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Upload meeting audio or paste transcripts to generate structured summaries, key decisions, and action items.
        </p>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222] no-print">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Meeting title (e.g., Q1 Infrastructure Planning)"
          className="w-full rounded-lg border border-slate-300 bg-transparent px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
        />
        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          rows={4}
          placeholder="Paste meeting transcript here, or upload an audio recording below..."
          className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading || transcript.trim().length < 15}
            onClick={() => processMeeting()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-40 dark:bg-[#7C5CFF]"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>{loading ? 'Processing...' : 'Summarize Transcript'}</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => audioRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Audio</span>
          </button>
          <input
            ref={audioRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) processMeeting(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-2 lg:col-span-4 no-print">
          <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Meeting History ({meetings.length})
          </h3>
          {meetings.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-white/[0.07] dark:bg-[#141222]">
              No meetings processed yet.
            </p>
          ) : (
            meetings.map((m) => (
              <div
                key={m.id}
                onClick={() => setSelected(m)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelected(m)}
                className={`cursor-pointer rounded-xl border p-3.5 ${
                  selected?.id === m.id
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-[#7C5CFF]/10'
                    : 'border-slate-200 bg-white dark:border-white/[0.07] dark:bg-[#141222]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{m.title}</p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeMeeting(m.id);
                    }}
                    aria-label="Delete meeting"
                    className="rounded p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  {m.actionItems?.length ?? 0} actions · {new Date(m.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))
          )}
        </div>

        <div className="lg:col-span-8">
          {selected ? (
            <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/[0.07]">
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {selected.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {new Date(selected.createdAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 no-print dark:border-slate-700 dark:text-slate-200"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Summary</h4>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {selected.summary}
                </p>
              </div>

              {selected.keyPoints?.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Key Points</h4>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
                    {selected.keyPoints.map((kp, i) => (
                      <li key={i}>{kp}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selected.actionItems?.length > 0 && (
                <div>
                  <h4 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Action Items</h4>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/[0.07]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-slate-500 dark:bg-[#0E0C18]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Task</th>
                          <th className="px-3 py-2 font-medium">Owner</th>
                          <th className="px-3 py-2 font-medium">Priority</th>
                          <th className="px-3 py-2 font-medium">Due</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                        {selected.actionItems.map((a, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 text-slate-800 dark:text-slate-200">{a.task}</td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{a.owner}</td>
                            <td className="px-3 py-2 font-medium text-slate-700 dark:text-slate-300">
                              {a.priority}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{a.due || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              <ResultActionBar
                title={selected.title || 'Meeting Notes'}
                content={[
                  `## Summary\n${selected.summary}`,
                  selected.keyPoints?.length
                    ? `## Key Points\n${selected.keyPoints.map((kp) => `- ${kp}`).join('\n')}`
                    : '',
                  selected.actionItems?.length
                    ? `## Action Items\n${selected.actionItems
                        .map((a) => `- [${a.priority}] ${a.task} (${a.owner}${a.due ? `, due ${a.due}` : ''})`)
                        .join('\n')}`
                    : '',
                ]
                  .filter(Boolean)
                  .join('\n\n')}
                chatPromptPrefix={`Help me draft a follow-up message or plan based on this meeting ("${selected.title || 'Meeting Notes'}"):`}
                filename={`meeting-${selected.title || 'notes'}`}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 dark:border-white/[0.07] dark:bg-[#141222]">
              Process a meeting transcript or audio clip to view notes here.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
