import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowLeft,
  Eye,
  EyeOff,
  Sun,
  Moon,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  auth,
  formatFirebaseAuthError,
  getFirebaseErrorCode,
  hasNativeAndroidBridgeObject,
  isEmbeddedWebView,
  setLocalSessionToken,
  signInWithGoogle,
  signInWithGoogleRedirect,
} from '../lib/firebase.ts';
import { useAppStore } from '../store/useAppStore.ts';
import type { UserProfile } from '../types/app.ts';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthScreenProps {
  onLocalAuthSuccess: (user: UserProfile) => void;
  initialError?: string | null;
}

export function AuthScreen({ onLocalAuthSuccess, initialError = null }: AuthScreenProps) {
  const { theme, toggleTheme } = useAppStore();
  const resetTokenFromUrl = new URLSearchParams(window.location.search).get('resetToken');

  const [mode, setMode] = useState<AuthMode>(resetTokenFromUrl ? 'reset' : 'login');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  React.useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);

  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  const switchMode = (next: AuthMode) => {
    setError(null);
    setNotice(null);
    setMode(next);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setNotice(null);
    setShowRedirectFallback(false);
    setGoogleLoading(true);
    try {
      const result = await signInWithGoogle();
      if (result.redirected) {
        setNotice('Redirecting to Google sign-in…');
      }
    } catch (err) {
      const code = getFirebaseErrorCode(err);
      setError(formatFirebaseAuthError(err));
      if (
        !hasNativeAndroidBridgeObject() &&
        !isEmbeddedWebView() &&
        code !== 'auth/unauthorized-domain' &&
        code !== 'auth/operation-not-allowed'
      ) {
        setShowRedirectFallback(true);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    if (hasNativeAndroidBridgeObject()) {
      await handleGoogleSignIn();
      return;
    }
    setError(null);
    setNotice('Redirecting to Google sign-in…');
    setGoogleLoading(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setNotice(null);
      setError(formatFirebaseAuthError(err));
      setGoogleLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Enter your username or email address and password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: loginIdentifier.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid username/email or password.');
        return;
      }
      setLocalSessionToken(data.token);
      onLocalAuthSuccess(data.user as UserProfile);
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!regUsername.trim() || !regEmail.trim() || !regPassword || !regConfirmPassword) {
      setError('Please complete all registration fields.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: regUsername.trim(),
          email: regEmail.trim(),
          password: regPassword,
          confirmPassword: regConfirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not create your account.');
        return;
      }
      setLocalSessionToken(data.token);
      onLocalAuthSuccess(data.user as UserProfile);
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const identifier = forgotIdentifier.trim();
    if (!identifier) {
      setError('Enter your username or email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not process your reset request.');
        return;
      }

      if (identifier.includes('@') && auth) {
        await sendPasswordResetEmail(auth, identifier).catch(() => {});
      }

      setNotice(
        data.emailDeliveryConfigured
          ? data.message
          : `${data.message} (Email delivery requires an SMTP server or Firebase Email/Password sign-in configured.)`,
      );
      setForgotIdentifier('');
    } catch {
      setError('Unable to submit password reset request. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!resetTokenFromUrl) {
      setError('Missing password reset token.');
      return;
    }
    if (resetPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: resetTokenFromUrl,
          password: resetPassword,
          confirmPassword: resetConfirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not reset password.');
        return;
      }
      window.history.replaceState({}, '', window.location.pathname);
      setNotice(data.message || 'Your password has been updated. You can sign in now.');
      setMode('login');
      setResetPassword('');
      setResetConfirmPassword('');
    } catch {
      setError('Unable to reach the server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-[#7C5CFF] focus:outline-none focus:ring-2 focus:ring-[#7C5CFF]/20 dark:border-white/[0.08] dark:bg-[#19162B] dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-[#8B5CF6]';

  return (
    <div className="byte-ambient-bg relative flex min-h-screen w-full flex-col items-center justify-center px-4 py-10 text-slate-900 dark:text-slate-100">
      {/* Top Bar */}
      <div className="fixed inset-x-0 top-0 flex items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-0.5 shadow-lg shadow-[#7C5CFF]/25 ring-1 ring-slate-200/80 dark:ring-white/15">
            <img
              src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
              alt="ByteAI"
              className="h-full w-full object-contain"
            />
          </div>
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            ByteAI<span className="text-[#7C5CFF] dark:text-[#A78BFA]">.</span>
          </span>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/80 text-slate-600 transition-colors hover:bg-slate-100 dark:border-white/[0.08] dark:bg-[#141222]/80 dark:text-slate-300 dark:hover:bg-white/[0.08]"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Centered Obsidian-Violet Auth Card */}
      <motion.div
        key={mode}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[440px] rounded-3xl border border-slate-200 bg-white/95 p-7 shadow-2xl sm:p-9 dark:border-white/[0.08] dark:bg-[#12101F]/95 dark:shadow-black/60"
      >
        <div className="mb-6 flex items-center justify-between">
          {mode === 'forgot' || mode === 'reset' ? (
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#7C5CFF]/30 bg-[#7C5CFF]/15 text-[#7C5CFF] shadow-lg shadow-[#7C5CFF]/20 dark:text-[#A78BFA]">
              <ShieldCheck className="h-6 w-6" />
            </div>
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1 shadow-xl shadow-[#7C5CFF]/25 ring-1 ring-slate-200/80 dark:ring-white/20">
              <img
                src="/assets/aistudio/ByteAI_logo_square_b63c8d34.png"
                alt="ByteAI logo"
                className="h-full w-full object-contain"
              />
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/[0.07] dark:bg-[#0B0914]">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-[#7C5CFF] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-[#7C5CFF] text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Register
              </button>
            </div>
          )}
        </div>

        <p className="text-[11px] font-semibold tracking-[0.14em] text-[#7C5CFF] dark:text-[#A78BFA]">
          {mode === 'login' && 'YOUR AI WORKSPACE'}
          {mode === 'register' && 'CREATE ACCOUNT'}
          {(mode === 'forgot' || mode === 'reset') && 'BYTEAI ACCOUNT SECURITY'}
        </p>

        <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-[28px] dark:text-white">
          {mode === 'login' && 'Sign in to ByteAI'}
          {mode === 'register' && 'Join ByteAI workspace'}
          {mode === 'forgot' && 'Reset your password'}
          {mode === 'reset' && 'Set a new password'}
        </h1>

        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 sm:text-sm dark:text-slate-400">
          {mode === 'login' && 'Enter your username or email and password to continue.'}
          {mode === 'register' && 'Create your account to chat, analyze documents, and build.'}
          {mode === 'forgot' && 'Enter your username or email to receive reset instructions.'}
          {mode === 'reset' && 'Choose a strong password of at least 8 characters.'}
        </p>

        {error && (
          <div
            role="alert"
            className="mt-5 space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          >
            <p className="break-words">{error}</p>
            {showRedirectFallback && (
              <button
                type="button"
                onClick={handleGoogleRedirectSignIn}
                disabled={googleLoading}
                className="inline-flex items-center font-semibold text-[#7C5CFF] underline underline-offset-2 hover:brightness-110 disabled:opacity-60 dark:text-[#A78BFA]"
              >
                Try redirect sign-in
              </button>
            )}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Username or email
              </label>
              <input
                id="login-identifier"
                type="text"
                autoComplete="username"
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                placeholder="alex or alex@company.com"
                required
                className={inputClass}
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-xs font-medium text-[#7C5CFF] hover:underline dark:text-[#A78BFA]"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((s) => !s)}
                  aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                >
                  {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/30 transition-all hover:brightness-110 disabled:opacity-60"
            >
              <span>{loading ? 'Signing in...' : 'Sign in'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200 dark:border-white/[0.08]" />
              </div>
              <div className="relative flex justify-center text-[11px]">
                <span className="bg-white px-2.5 text-slate-400 dark:bg-[#12101F] dark:text-slate-500">
                  Or continue with
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={googleLoading}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-white/[0.09] dark:bg-[#19162B] dark:text-slate-100 dark:hover:bg-[#221E3A]"
            >
              <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="mt-6 space-y-3.5">
            <div>
              <label htmlFor="reg-username" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Username
              </label>
              <input
                id="reg-username"
                type="text"
                autoComplete="username"
                value={regUsername}
                onChange={(e) => setRegUsername(e.target.value)}
                placeholder="alex.chen"
                required
                minLength={3}
                maxLength={30}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Email address
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="alex@company.com"
                required
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Password
              </label>
              <div className="relative">
                <input
                  id="reg-password"
                  type={showRegPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  required
                  minLength={8}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowRegPassword((s) => !s)}
                  aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                >
                  {showRegPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="reg-confirm" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Confirm password
              </label>
              <div className="relative">
                <input
                  id="reg-confirm"
                  type={showRegConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  required
                  minLength={8}
                  className={`${inputClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowRegConfirm((s) => !s)}
                  aria-label={showRegConfirm ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                >
                  {showRegConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/30 transition-all hover:brightness-110 disabled:opacity-60"
            >
              <span>{loading ? 'Creating account...' : 'Create account'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
            <div>
              <label htmlFor="forgot-identifier" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Username or email address
              </label>
              <input
                id="forgot-identifier"
                type="text"
                autoComplete="username"
                value={forgotIdentifier}
                onChange={(e) => setForgotIdentifier(e.target.value)}
                placeholder="alex or alex@company.com"
                required
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/30 transition-all hover:brightness-110 disabled:opacity-60"
            >
              <span>{loading ? 'Submitting...' : 'Send Reset Instructions'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-white/[0.08] dark:text-slate-300 dark:hover:bg-white/[0.05]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        {mode === 'reset' && (
          <form onSubmit={handleResetPassword} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reset-password" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                New password
              </label>
              <input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                required
                minLength={8}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="reset-confirm" className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Confirm new password
              </label>
              <input
                id="reset-confirm"
                type="password"
                autoComplete="new-password"
                value={resetConfirmPassword}
                onChange={(e) => setResetConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                required
                minLength={8}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#7C5CFF] to-[#936BFF] px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#7C5CFF]/30 transition-all hover:brightness-110 disabled:opacity-60"
            >
              <span>{loading ? 'Updating...' : 'Update Password'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => switchMode('login')}
              className="flex w-full items-center justify-center gap-1.5 text-xs font-medium text-slate-500 hover:underline dark:text-slate-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-[11px] text-slate-500 dark:text-slate-500">
          Powered by Gemini, Cohere, Groq, OpenRouter &amp; Ollama · PostgreSQL RAG
        </p>
      </motion.div>
    </div>
  );
}
