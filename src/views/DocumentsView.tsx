import React, { useState, useRef } from 'react';
import { Upload, FileText, Trash2, Search, Sparkles, Smartphone } from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { MarkdownRenderer } from '../components/MarkdownRenderer.tsx';
import { ResultActionBar } from '../components/ResultActionBar.tsx';
import { SkeletonContentBlock } from '../components/Skeleton.tsx';
import type { DocumentItem } from '../types/app.ts';

interface RagMatch {
  documentId: number;
  docTitle: string;
  pageRef: string;
  score: number;
  excerpt: string;
}

export function DocumentsView({
  documents,
  onRefresh,
}: {
  documents: DocumentItem[];
  onRefresh: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [collectionName, setCollectionName] = useState('Default');
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');

  const [selectedDocIds, setSelectedDocIds] = useState<number[]>([]);
  const [ragQuery, setRagQuery] = useState('');
  const [compareMode, setCompareMode] = useState(false);
  const [ragLoading, setRagLoading] = useState(false);
  const [ragAnswer, setRagAnswer] = useState<string | null>(null);
  const [ragMatches, setRagMatches] = useState<RagMatch[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileUpload = async (file: File) => {
    const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError(
        `This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB. The maximum upload size is 25 MB.`,
      );
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const form = new FormData();
      form.append('file', file);
      form.append('collectionName', collectionName || 'Default');
      const res = await fetch('/api/v1/documents', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const text = await res.text();
      let data: { error?: string } = {};
      try {
        data = text ? (JSON.parse(text) as { error?: string }) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        if (res.status === 413) {
          throw new Error('This file is too large to upload (max 25 MB).');
        }
        throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
      }
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteTitle.trim() || !pasteContent.trim()) return;
    setUploading(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/documents', {
        method: 'POST',
        body: JSON.stringify({
          title: pasteTitle.trim(),
          content: pasteContent.trim(),
          collectionName: collectionName || 'Default',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Indexing failed.');
      setPasteTitle('');
      setPasteContent('');
      setPasteMode(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Indexing failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: number) => {
    await authFetch(`/api/v1/documents/${id}`, { method: 'DELETE' });
    setSelectedDocIds((prev) => prev.filter((x) => x !== id));
    onRefresh();
  };

  const runRagQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    setRagLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/rag/query', {
        method: 'POST',
        body: JSON.stringify({
          query: ragQuery.trim(),
          documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
          compareMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'RAG query failed.');
      setRagAnswer(data.answer);
      setRagMatches(data.matches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setRagLoading(false);
    }
  };

  const toggleSelect = (id: number) => {
    setSelectedDocIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id],
    );
  };

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Document Intelligence & RAG
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload PDFs, local APKs, images, Markdown, CSV, or text. Files are inspected or chunked, embedded with vector search, and stored in PostgreSQL.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPasteMode(!pasteMode)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {pasteMode ? 'Cancel Paste' : 'Paste Text'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? 'Indexing...' : 'Upload File'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".pdf,.apk,application/vnd.android.package-archive,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileUpload(f);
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

      {pasteMode && (
        <form
          onSubmit={handlePasteSubmit}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Document title"
              required
              className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
            <input
              value={collectionName}
              onChange={(e) => setCollectionName(e.target.value)}
              placeholder="Collection (e.g., Policies)"
              className="rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
          </div>
          <textarea
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            rows={5}
            required
            placeholder="Paste document text, policy clauses, or Markdown notes here..."
            className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />
          <button
            type="submit"
            disabled={uploading}
            className="rounded-lg bg-[#7C5CFF] px-4 py-2 text-xs font-medium text-white hover:brightness-110 disabled:opacity-50"
          >
            {uploading ? 'Indexing...' : 'Index Document'}
          </button>
        </form>
      )}

      {/* RAG Query Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#141222]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Hybrid Semantic Q&A {selectedDocIds.length > 0 ? `(${selectedDocIds.length} selected)` : '(All documents)'}
          </h3>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={compareMode}
              onChange={(e) => setCompareMode(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            <span>Compare documents</span>
          </label>
        </div>

        <form onSubmit={runRagQuery} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              placeholder="Ask a question across your indexed documents..."
              className="w-full rounded-lg border border-slate-300 bg-transparent py-2.5 pl-10 pr-4 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
          </div>
          <button
            type="submit"
            disabled={ragLoading || documents.length === 0}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#7C5CFF] px-5 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-40 dark:bg-[#7C5CFF]"
          >
            <Sparkles className="h-4 w-4" />
            <span>{ragLoading ? 'Analyzing...' : 'Query'}</span>
          </button>
        </form>

        {ragLoading && (
          <div className="mt-5 border-t border-slate-200 pt-5 dark:border-white/[0.07]">
            <SkeletonContentBlock title="Analyzing documents..." />
          </div>
        )}

        {!ragLoading && ragAnswer && (
          <div className="mt-5 space-y-4 border-t border-slate-200 pt-5 dark:border-white/[0.07]">
            <MarkdownRenderer content={ragAnswer} />
            <ResultActionBar
              title="Document Answer"
              content={ragAnswer}
              chatPromptPrefix="Continue discussing this answer from my documents:"
              filename="document-answer"
            />
            {ragMatches.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Retrieved Passages</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {ragMatches.map((m, idx) => (
                    <div
                      key={`${m.documentId}-${idx}`}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/[0.07] dark:bg-[#0E0C18]"
                    >
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {m.docTitle} · {m.pageRef} · <span className="tabular-nums">{(m.score * 100).toFixed(0)}% match</span>
                      </p>
                      <p className="mt-1 line-clamp-3 text-slate-600 dark:text-slate-400">{m.excerpt}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Document Library */}
      <div>
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Indexed Library ({documents.length})
        </h3>
        {documents.length === 0 ? (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileUpload(f);
            }}
            className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center dark:border-slate-700 dark:bg-[#141222]"
          >
            <FileText className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
              Drop a document here or click Upload File
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Supports PDF, local APK (structure & permissions analysis), PNG/JPG OCR, TXT, Markdown, CSV, and JSON (up to 25 MB).
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#141222]">
            {documents.map((doc) => (
              <div key={doc.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selectedDocIds.includes(doc.id)}
                    onChange={() => toggleSelect(doc.id)}
                    className="mt-1 rounded border-slate-300 text-indigo-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {(doc.mimeType === 'application/vnd.android.package-archive' || /\.apk$/i.test(doc.filename)) && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <Smartphone className="h-3 w-3" />
                          APK
                        </span>
                      )}
                      <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                        {doc.title}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {doc.collectionName} · {doc.chunkCount} chunks · {formatBytes(doc.sizeBytes)} ·{' '}
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </p>
                    {doc.summary && (
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {doc.summary}
                      </p>
                    )}
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => handleDelete(doc.id)}
                  aria-label="Delete document"
                  className="self-end rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 sm:self-start dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
