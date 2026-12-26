import React, { useEffect, useState } from 'react';
import { Users, Plus, Trash2, Copy, Check } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { WorkspaceItem } from '../types/app.ts';

export function WorkspacesView() {
  const [workspaces, setWorkspaces] = useState<WorkspaceItem[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await authFetch('/api/v1/workspaces');
    const data = await res.json();
    if (res.ok) setWorkspaces(data.workspaces ?? []);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const createWs = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch('/api/v1/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not create workspace.');
      return;
    }
    setName('');
    setDescription('');
    setNotice('Workspace created.');
    load();
  };

  const joinWs = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await authFetch('/api/v1/workspaces/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Invalid invite code.');
      return;
    }
    setInviteCode('');
    setNotice(`Joined ${data.workspace.name}.`);
    load();
  };

  const removeWs = async (id: number) => {
    await authFetch(`/api/v1/workspaces/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Shared Workspaces
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Create team spaces, share invite codes, and manage member access backed by PostgreSQL.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <form
          onSubmit={createWs}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Create Team Workspace</h3>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workspace name (e.g., Platform Engineering)"
            required
            className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Description"
            className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 dark:bg-[#7C5CFF]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create Workspace</span>
          </button>
        </form>

        <form
          onSubmit={joinWs}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Join with Invite Code</h3>
          <p className="text-xs text-slate-500">Enter an existing team workspace code to become a member.</p>
          <input
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Invite code (e.g., 8F4A2B1C9D)"
            required
            className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 font-mono text-sm uppercase focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <button
            type="submit"
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Join Workspace
          </button>
        </form>
      </div>

      <div className="space-y-4">
        {workspaces.map((ws) => (
          <div
            key={ws.id}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                  <Users className="h-4 w-4 text-indigo-600 dark:text-[#A78BFA]" />
                  <span>{ws.name}</span>
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Your role: {ws.memberRole} · {ws.members.length} members
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(ws.inviteCode).catch(() => {});
                    setCopiedCode(ws.inviteCode);
                    setTimeout(() => setCopiedCode(null), 1600);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1 font-mono text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                >
                  {copiedCode === ws.inviteCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{ws.inviteCode}</span>
                </button>
                {ws.memberRole === 'owner' && (
                  <button
                    type="button"
                    onClick={() => removeWs(ws.id)}
                    aria-label="Delete workspace"
                    className="rounded p-1.5 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            {ws.description && (
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{ws.description}</p>
            )}
            <div className="mt-4 divide-y divide-slate-100 border-t border-slate-200 pt-2 dark:divide-white/[0.06] dark:border-white/[0.07]">
              {ws.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="text-slate-800 dark:text-slate-200">
                    {m.displayName} <span className="text-slate-400">· {m.email}</span>
                  </span>
                  <span className="text-slate-500">{m.role}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
