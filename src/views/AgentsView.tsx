import React, { useEffect, useState } from 'react';
import { Bot, Play, Plus, Trash2, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import type { AgentItem, AgentRunItem } from '../types/app.ts';

export function AgentsView() {
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [runs, setRuns] = useState<AgentRunItem[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentItem | null>(null);
  const [taskInput, setTaskInput] = useState('');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBuilder, setShowBuilder] = useState(false);

  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [newTools, setNewTools] = useState<string[]>(['memory_context']);
  const [newApproval, setNewApproval] = useState(false);

  const loadAgents = async () => {
    try {
      const res = await authFetch('/api/v1/agents');
      const data = await res.json();
      if (res.ok) {
        setAgents(data.agents ?? []);
        setRuns(data.runs ?? []);
        if (!selectedAgent && data.agents?.length) {
          setSelectedAgent(data.agents[0]);
        }
      }
    } catch {
      setError('Could not load agents.');
    }
  };

  useEffect(() => {
    loadAgents();
  }, []);

  const runAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !taskInput.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/agents/${selectedAgent.id}/run`, {
        method: 'POST',
        body: JSON.stringify({ input: taskInput.trim(), useWebSearch }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent execution failed.');
      setRuns((prev) => [data.run, ...prev]);
      setTaskInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Agent run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleDecision = async (runId: number, decision: 'approve' | 'reject') => {
    try {
      const res = await authFetch(`/api/v1/agents/runs/${runId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (res.ok && data.run) {
        setRuns((prev) => prev.map((r) => (r.id === runId ? data.run : r)));
      }
    } catch {
      setError('Could not record approval decision.');
    }
  };

  const createAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await authFetch('/api/v1/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          role: newRole,
          description: newDesc,
          instructions: newInstructions,
          tools: newTools,
          requiresApproval: newApproval,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create agent.');
      setAgents((prev) => [data.agent, ...prev]);
      setSelectedAgent(data.agent);
      setShowBuilder(false);
      setNewName('');
      setNewRole('');
      setNewDesc('');
      setNewInstructions('');
      setNewApproval(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create agent.');
    }
  };

  const deleteAgent = async (id: number) => {
    await authFetch(`/api/v1/agents/${id}`, { method: 'DELETE' });
    setAgents((prev) => prev.filter((a) => a.id !== id));
    if (selectedAgent?.id === id) setSelectedAgent(null);
  };

  const toggleTool = (tool: string) => {
    setNewTools((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">AI Agents</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Run specialized agents with tool routing, document retrieval, web search, and human approval checkpoints.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder(!showBuilder)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 dark:bg-[#7C5CFF]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{showBuilder ? 'Close Builder' : 'Create Agent'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {showBuilder && (
        <form
          onSubmit={createAgent}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">New Custom Agent</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Agent name (e.g., Security Reviewer)"
              required
              className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
            <input
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
              placeholder="Role (e.g., Application Security Analyst)"
              required
              className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
          </div>
          <input
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Short description of what this agent does"
            required
            className="w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <textarea
            value={newInstructions}
            onChange={(e) => setNewInstructions(e.target.value)}
            rows={3}
            placeholder="System instructions for behavior, tone, and constraints..."
            required
            className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
            {['google_search', 'rag_search', 'memory_context'].map((t) => (
              <label key={t} className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newTools.includes(t)}
                  onChange={() => toggleTool(t)}
                />
                <span>{t.replace('_', ' ')}</span>
              </label>
            ))}
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={newApproval}
                onChange={(e) => setNewApproval(e.target.checked)}
              />
              <span>Require human approval</span>
            </label>
          </div>
          <button
            type="submit"
            className="rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110"
          >
            Save Agent
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Agent Roster */}
        <div className="space-y-2 lg:col-span-4">
          {agents.map((agent) => {
            const active = selectedAgent?.id === agent.id;
            return (
              <div
                key={agent.id}
                onClick={() => setSelectedAgent(agent)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedAgent(agent)}
                className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                  active
                    ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-[#7C5CFF]/10'
                    : 'border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.07] dark:bg-[#141222] dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                      <Bot className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-[#A78BFA]" />
                      <span className="truncate">{agent.name}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {agent.role} · {agent.isBuiltIn ? 'Built-in' : 'Custom'}
                    </p>
                  </div>
                  {!agent.isBuiltIn && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteAgent(agent.id);
                      }}
                      aria-label="Delete custom agent"
                      className="rounded p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {agent.description}
                </p>
              </div>
            );
          })}
        </div>

        {/* Execution & History */}
        <div className="space-y-6 lg:col-span-8">
          {selectedAgent && (
            <form
              onSubmit={runAgent}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
            >
              <div className="mb-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Run {selectedAgent.name}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Tools: {(selectedAgent.tools ?? []).join(', ') || 'none'}
                  {selectedAgent.requiresApproval ? ' · Requires human approval' : ''}
                </p>
              </div>
              <textarea
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                rows={3}
                placeholder={`Assign a task to ${selectedAgent.name}...`}
                className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                {selectedAgent.tools?.includes('google_search') ? (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={useWebSearch}
                      onChange={(e) => setUseWebSearch(e.target.checked)}
                    />
                    <span>Enable live web search (requires search quota)</span>
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={running || !taskInput.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>{running ? 'Running workflow...' : 'Execute Agent'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Execution History */}
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Execution History ({runs.length})
            </h3>
            {runs.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-white/[0.07] dark:bg-[#141222] dark:text-slate-400">
                No agent runs yet. Choose an agent and submit a task above.
              </p>
            ) : (
              runs.map((run) => {
                const ag = agents.find((a) => a.id === run.agentId);
                return (
                  <div
                    key={run.id}
                    className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-white/[0.07]">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {ag?.name || 'Agent'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {run.status.replace('_', ' ')} · {new Date(run.createdAt).toLocaleString()}
                        </p>
                      </div>
                      {run.status === 'awaiting_approval' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDecision(run.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(run.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-3 py-1 text-xs font-medium text-white hover:bg-rose-700"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
                      Task: {run.input}
                    </p>
                    {run.steps && run.steps.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {run.steps.map((s, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1">
                            {s.status === 'awaiting_approval' ? (
                              <Clock className="h-3 w-3 text-amber-500" />
                            ) : s.status === 'rejected' ? (
                              <XCircle className="h-3 w-3 text-rose-500" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                            )}
                            <span>{s.step}</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-4">
                      <MarkdownRenderer content={run.output} />
                      <ResultActionBar
                        className="mt-3"
                        title={`Agent Run #${run.id}`}
                        content={run.output}
                        chatPromptPrefix="Continue working from this AI agent output:"
                        filename={`agent-run-${run.id}`}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
