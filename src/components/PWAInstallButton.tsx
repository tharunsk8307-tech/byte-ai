import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === 'card' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/10 p-4 dark:border-[#7C5CFF]/30 dark:bg-[#191430]">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Install ByteAI App
            </p>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {isIOS
                ? 'Add ByteAI to your Home Screen for full-screen access.'
                : 'Install ByteAI on your device for instant launch and offline shell caching.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#7C5CFF]/25 transition hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isIOS ? 'How to install' : 'Install App'}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install ByteAI app"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#7C5CFF]/15 px-2.5 text-xs font-semibold text-[#6D28D9] transition-colors hover:bg-[#7C5CFF]/25 sm:px-3 dark:text-[#C4B5FD] dark:hover:bg-[#7C5CFF]/30"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className="hidden sm:inline">Install</span>
        </button>
      )}

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-white/[0.1] dark:bg-[#141222]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Install ByteAI on iPhone / iPad
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7C5CFF]/15 text-xs font-bold text-[#7C5CFF] dark:text-[#A78BFA]">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-3.5 w-3.5 align-text-bottom" /> <strong>Share</strong> button in Safari.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7C5CFF]/15 text-xs font-bold text-[#7C5CFF] dark:text-[#A78BFA]">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#7C5CFF]/15 text-xs font-bold text-[#7C5CFF] dark:text-[#A78BFA]">
                  3
                </span>
                <span>
                  Tap <strong>Add</strong> to launch ByteAI as an app.
                </span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#7C5CFF] py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
