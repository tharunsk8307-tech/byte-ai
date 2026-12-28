import React, { useState } from 'react';
import { Copy, Check, Share2, Download, MessageSquarePlus } from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';

interface ResultActionBarProps {
  title: string;
  content: string;
  chatPromptPrefix?: string;
  filename?: string;
  className?: string;
}

interface ByteAIAndroidShareBridge {
  shareText?: (title: string, text: string) => boolean;
}

export function ResultActionBar({
  title,
  content,
  chatPromptPrefix,
  filename,
  className = '',
}: ResultActionBarProps) {
  const { setActiveSection, setActiveConversationId, setPendingChatDraft } = useAppStore();
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);

  const trimmed = content.trim();
  if (!trimmed) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmed);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleShare = async () => {
    const bridge = (window as unknown as { ByteAIAndroid?: ByteAIAndroidShareBridge }).ByteAIAndroid;
    const shareBody = trimmed.length > 8000 ? `${trimmed.slice(0, 8000)}\n\n…` : trimmed;

    if (bridge?.shareText) {
      const ok = bridge.shareText(title, shareBody);
      if (ok) {
        setShared(true);
        setTimeout(() => setShared(false), 1600);
        return;
      }
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: shareBody });
        setShared(true);
        setTimeout(() => setShared(false), 1600);
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
      }
    }

    await handleCopy();
    setShared(true);
    setTimeout(() => setShared(false), 1600);
  };

  const handleDownload = () => {
    const safeName = (filename || title || 'byteai-result')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'byteai-result';
    const blob = new Blob([`# ${title}\n\n${trimmed}\n`], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAskInChat = () => {
    const snippet = trimmed.length > 4500 ? `${trimmed.slice(0, 4500)}\n\n[truncated]` : trimmed;
    const prefix = chatPromptPrefix || `Continue discussing "${title}":`;
    setPendingChatDraft(`${prefix}\n\n${snippet}`);
    setActiveConversationId(null);
    setActiveSection('chat');
  };

  const btnClass =
    'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08] dark:hover:text-white';

  return (
    <div
      className={`flex w-full min-w-0 flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-3 dark:border-white/[0.07] no-print ${className}`}
    >
      <button type="button" onClick={handleCopy} className={btnClass} aria-label="Copy result">
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>

      <button type="button" onClick={handleShare} className={btnClass} aria-label="Share result">
        {shared ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Share2 className="h-3.5 w-3.5" />}
        <span>{shared ? 'Shared' : 'Share'}</span>
      </button>

      <button type="button" onClick={handleDownload} className={btnClass} aria-label="Download markdown">
        <Download className="h-3.5 w-3.5" />
        <span>Save .md</span>
      </button>

      <button
        type="button"
        onClick={handleAskInChat}
        aria-label="Continue in Chat"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#7C5CFF]/30 bg-[#7C5CFF]/10 px-2.5 py-1.5 text-xs font-semibold text-[#6D28D9] transition-colors hover:bg-[#7C5CFF]/20 dark:border-[#7C5CFF]/35 dark:text-[#C4B5FD] dark:hover:bg-[#7C5CFF]/25"
      >
        <MessageSquarePlus className="h-3.5 w-3.5" />
        <span>Ask in Chat</span>
      </button>
    </div>
  );
}
