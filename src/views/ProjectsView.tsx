import React, { useState } from 'react';
import { FolderKanban, Plus, Trash2, ArrowRight } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ProjectItem } from '../types/app.ts';

export function ProjectsView({
  projects,
  onRefresh,
  onStartChatWithProject,
}: {
  projects: ProjectItem[];
  onRefresh: () => void;
  onStartChatWithProject: (projectId: number) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      const res = await authFetch('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description, systemPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create project.');
      setName('');
      setDescription('');
      setSystemPrompt('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    }
  };

  const remove = async (id: number) => {
    await authFetch(`/api/v1/projects/${id}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Projects</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Organize conversations with reusable project-level instructions and context.
        </p>
      </div>

      <form
        onSubmit={createProject}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            required
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short description"
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
        </div>
        <textarea
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          rows={3}
          placeholder="Custom system instructions applied automatically when chatting inside this project..."
          className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 dark:bg-[#7C5CFF]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Create Project</span>
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {projects.map((p) => (
          <div
            key={p.id}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <FolderKanban className="h-4 w-4 text-indigo-600 dark:text-[#A78BFA]" />
                  <span>{p.name}</span>
                </h3>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  aria-label="Delete project"
                  className="rounded p-1 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {p.description && (
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{p.description}</p>
              )}
              {p.systemPrompt && (
                <p className="mt-2 line-clamp-2 font-mono text-xs text-slate-500">{p.systemPrompt}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onStartChatWithProject(p.id)}
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline dark:text-[#A78BFA]"
            >
              <span>Start chat in project</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
