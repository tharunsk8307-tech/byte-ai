import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, X, CheckCircle2, Smartphone } from 'lucide-react';

export interface InstalledAppVersion {
  versionName: string;
  versionCode: number;
  packageName?: string;
}

export interface LatestReleaseInfo {
  tag: string;
  name: string;
  versionName: string;
  versionCode: number | null;
  htmlUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  apkSizeBytes: number | null;
  notes: string;
  publishedAt: string | null;
}

interface ByteAIAndroidVersionBridge {
  getAppVersion?: () => string;
  openExternalUrl?: (url: string) => void;
}

export const UPDATE_REPO_STORAGE_KEY = 'byteai-github-repo';

export function getInstalledAndroidVersion(): InstalledAppVersion | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { ByteAIAndroid?: ByteAIAndroidVersionBridge }).ByteAIAndroid;
  if (!bridge?.getAppVersion) return null;
  try {
    const parsed = JSON.parse(bridge.getAppVersion()) as Partial<InstalledAppVersion>;
    if (typeof parsed.versionCode === 'number' && typeof parsed.versionName === 'string') {
      return {
        versionName: parsed.versionName,
        versionCode: parsed.versionCode,
        packageName: parsed.packageName,
      };
    }
  } catch {
    // older or malformed bridge response
  }
  return null;
}

export function openReleaseUrl(url: string): void {
  const bridge = (window as unknown as { ByteAIAndroid?: ByteAIAndroidVersionBridge }).ByteAIAndroid;
  if (bridge?.openExternalUrl) {
    bridge.openExternalUrl(url);
    return;
  }
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
}

export function readStoredUpdateRepo(): string {
  try {
    return window.localStorage.getItem(UPDATE_REPO_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function AppUpdateBanner() {
  const [latest, setLatest] = useState<LatestReleaseInfo | null>(null);
  const [installed, setInstalled] = useState<InstalledAppVersion | null>(null);
  const [dismissedTag, setDismissedTag] = useState<string | null>(null);

  useEffect(() => {
    const current = getInstalledAndroidVersion();
    if (!current) return;
    setInstalled(current);

    const storedRepo = readStoredUpdateRepo();
    const qs = storedRepo ? `?repo=${encodeURIComponent(storedRepo)}` : '';
    fetch(`/api/app/latest-release${qs}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const rel = data?.latest as LatestReleaseInfo | null;
        if (!rel || typeof rel.versionCode !== 'number') return;
        if (rel.versionCode > current.versionCode) {
          const dismissed = window.sessionStorage.getItem('byteai-dismissed-update');
          if (dismissed !== rel.tag) {
            setLatest(rel);
          }
        }
      })
      .catch(() => {
        // silent background check
      });
  }, []);

  if (!installed || !latest || dismissedTag === latest.tag) return null;

  const targetUrl = latest.apkUrl || latest.htmlUrl;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-1/2 z-40 flex w-[min(26rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-3 rounded-2xl border border-[#7C5CFF]/40 bg-[#141029]/95 p-3 text-white shadow-2xl backdrop-blur-md lg:bottom-5"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#7C5CFF]/25 text-[#C4B5FD]">
        <Smartphone className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-semibold text-white">
          Update available · {latest.tag}
        </p>
        <p className="truncate text-[11px] text-slate-300">
          Installed v{installed.versionName} (build {installed.versionCode})
        </p>
      </div>
      <button
        type="button"
        onClick={() => openReleaseUrl(targetUrl)}
        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#7C5CFF] px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Get APK</span>
      </button>
      <button
        type="button"
        aria-label="Dismiss update notice"
        onClick={() => {
          setDismissedTag(latest.tag);
          try {
            window.sessionStorage.setItem('byteai-dismissed-update', latest.tag);
          } catch {
            // ignore
          }
        }}
        className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function AppUpdateSettingsCard() {
  const installed = getInstalledAndroidVersion();
  const [repo, setRepo] = useState(readStoredUpdateRepo);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latest, setLatest] = useState<LatestReleaseInfo | null>(null);

  const checkForUpdates = async (force = true) => {
    setChecking(true);
    setError(null);
    setStatus(null);
    const trimmed = repo.trim();
    try {
      if (trimmed) {
        window.localStorage.setItem(UPDATE_REPO_STORAGE_KEY, trimmed);
      } else {
        window.localStorage.removeItem(UPDATE_REPO_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }

    try {
      const params = new URLSearchParams();
      if (trimmed) params.set('repo', trimmed);
      if (force) params.set('force', 'true');
      const res = await fetch(`/api/app/latest-release?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not check GitHub Releases.');
      }
      if (!data.configured) {
        setLatest(null);
        setStatus('Enter your GitHub repository (owner/repo) to check for APK releases.');
        return;
      }
      if (data.repo && !trimmed) {
        setRepo(data.repo);
      }
      const rel = data.latest as LatestReleaseInfo | null;
      if (!rel) {
        setLatest(null);
        setStatus(data.message || 'No published releases found yet.');
        return;
      }
      setLatest(rel);
      if (installed && typeof rel.versionCode === 'number') {
        if (rel.versionCode > installed.versionCode) {
          setStatus(`New version ${rel.tag} is available (installed build ${installed.versionCode}).`);
        } else {
          setStatus(`You are up to date (build ${installed.versionCode}).`);
        }
      } else {
        setStatus(`Latest release: ${rel.tag}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update check failed.');
    } finally {
      setChecking(false);
    }
  };

  const hasUpdate =
    Boolean(installed && latest && typeof latest.versionCode === 'number' && latest.versionCode > installed.versionCode);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-white/[0.07] dark:bg-[#141222]">
      <div className="mb-4 flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#7C5CFF]/25 bg-[#7C5CFF]/15 text-[#7C5CFF] dark:text-[#A78BFA]">
          <Smartphone className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Android App Updates
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {installed
              ? `Installed: v${installed.versionName} (build ${installed.versionCode})`
              : 'Check GitHub Releases for the latest signed ByteAI APK.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          placeholder="GitHub repo (e.g. username/byteai)"
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#7C5CFF] focus:outline-none dark:border-white/[0.08] dark:bg-[#0F0D1A] dark:text-slate-100 dark:placeholder-slate-500"
        />
        <button
          type="button"
          onClick={() => void checkForUpdates(true)}
          disabled={checking}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#7C5CFF] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          <span>{checking ? 'Checking...' : 'Check for updates'}</span>
        </button>
      </div>

      {error && (
        <p className="mt-3 text-xs text-rose-500">{error}</p>
      )}
      {status && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${hasUpdate ? 'text-[#A78BFA]' : 'text-emerald-500'}`} />
          <span>{status}</span>
        </p>
      )}

      {latest && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/[0.07] dark:bg-[#0F0D1A]">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
              {latest.name} ({latest.tag})
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {latest.apkName
                ? `${latest.apkName}${latest.apkSizeBytes ? ` · ${(latest.apkSizeBytes / 1024 / 1024).toFixed(1)} MB` : ''}`
                : 'View release notes on GitHub'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openReleaseUrl(latest.apkUrl || latest.htmlUrl)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#7C5CFF] px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{latest.apkUrl ? 'Download APK' : 'Open Release'}</span>
          </button>
        </div>
      )}
    </section>
  );
}
