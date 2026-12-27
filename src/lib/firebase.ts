import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  initializeAuth,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface NativeGoogleResult {
  idToken?: string;
  error?: string;
  code?: string;
}

interface ByteAIAndroidBridge {
  signInWithGoogle: () => void;
  signOut?: () => void;
}

declare global {
  interface Window {
    ByteAIAndroid?: ByteAIAndroidBridge;
    __byteAINativeGoogleResult?: (result: NativeGoogleResult) => void;
  }
}

const REDIRECT_FLAG_KEY = 'byte-google-redirect-pending';

let app: FirebaseApp | null = null;
let initializedAuth: Auth | null = null;
let initError: string | null = null;

try {
  if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId) {
    throw new Error('Firebase configuration is missing required keys.');
  }
  const alreadyInitialized = getApps().length > 0;
  app = alreadyInitialized ? getApp() : initializeApp(firebaseConfig);
  if (alreadyInitialized) {
    initializedAuth = getAuth(app);
  } else {
    try {
      initializedAuth = initializeAuth(app, {
        persistence: [
          indexedDBLocalPersistence,
          browserLocalPersistence,
          browserSessionPersistence,
          inMemoryPersistence,
        ],
        popupRedirectResolver: browserPopupRedirectResolver,
      });
    } catch {
      initializedAuth = getAuth(app);
    }
  }
} catch (err) {
  initError = err instanceof Error ? err.message : 'Unable to initialize Firebase Authentication.';
  console.error('Firebase client initialization failed:', err);
}

export const auth: Auth | null = initializedAuth;
export const firebaseInitError: string | null = initError;
export const firebaseAuthDomain: string = firebaseConfig.authDomain;
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

function setRedirectPending(pending: boolean): void {
  try {
    if (pending) {
      window.sessionStorage.setItem(REDIRECT_FLAG_KEY, String(Date.now()));
    } else {
      window.sessionStorage.removeItem(REDIRECT_FLAG_KEY);
    }
  } catch {
    // Storage may be blocked in restricted WebViews or private mode
  }
}

function wasRedirectPending(): boolean {
  try {
    const val = window.sessionStorage.getItem(REDIRECT_FLAG_KEY);
    if (!val) return false;
    const ts = Number(val);
    return Number.isFinite(ts) && Date.now() - ts < 5 * 60_000;
  } catch {
    return false;
  }
}

export function hasNativeAndroidBridgeObject(): boolean {
  return typeof window !== 'undefined' && window.ByteAIAndroid != null;
}

export function hasNativeGoogleBridge(): boolean {
  return (
    hasNativeAndroidBridgeObject() &&
    typeof window.ByteAIAndroid?.signInWithGoogle === 'function'
  );
}

export function isEmbeddedWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /\bwv\b|; wv\)|FBAN|FBAV|Instagram|Line\/|Twitter|Snapchat/i.test(ua);
}

export function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

export function formatFirebaseAuthError(err: unknown): string {
  const code = getFirebaseErrorCode(err);
  const rawMessage = err instanceof Error ? err.message : 'Unable to complete sign-in.';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google sign-in is blocked for "${host}". Add it under Firebase Console → Authentication → Settings → Authorized domains (${code}).`;
    case 'auth/popup-blocked':
      return `Your browser blocked the Google sign-in popup (${code}). Redirecting or tap "Try redirect sign-in" below.`;
    case 'auth/popup-closed-by-user':
      return `Sign-in window was closed before completing (${code}). Please try again or use redirect sign-in.`;
    case 'auth/cancelled-popup-request':
      return `Another sign-in attempt interrupted this one (${code}). Please try again.`;
    case 'auth/operation-not-allowed':
      return `Google sign-in is not enabled in Firebase Authentication (${code}).`;
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return `This browser blocks sign-in storage or cookies (${code}). Enable cookies/storage, open in Chrome, or sign in with username/email and password.`;
    case 'auth/network-request-failed':
      return `Network error during Google sign-in (${code}). Check your connection and try again.`;
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return `Firebase app configuration error (${code}). Check your Firebase project settings.`;
    default:
      if (!code) return rawMessage;
      return rawMessage.includes(code) ? rawMessage : `${rawMessage} (${code})`;
  }
}

export async function signInWithGoogleRedirect(): Promise<void> {
  if (hasNativeAndroidBridgeObject()) {
    throw new Error(
      'Browser redirect sign-in is disabled inside the ByteAI Android app. Use native Google Sign-In.',
    );
  }
  if (!auth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable on this browser.');
  }
  setRedirectPending(true);
  try {
    await signInWithRedirect(auth, googleAuthProvider, browserPopupRedirectResolver);
  } catch (err) {
    setRedirectPending(false);
    throw err;
  }
}

let pendingNativeReject: ((err: Error) => void) | null = null;
let pendingNativeTimeout: number | null = null;

function clearPendingNativeGoogleSignIn(): void {
  if (pendingNativeTimeout !== null) {
    window.clearTimeout(pendingNativeTimeout);
    pendingNativeTimeout = null;
  }
  pendingNativeReject = null;
  if (typeof window !== 'undefined' && window.__byteAINativeGoogleResult) {
    delete window.__byteAINativeGoogleResult;
  }
}

export function signInWithNativeGoogleBridge(): Promise<User> {
  if (!auth) {
    return Promise.reject(new Error(firebaseInitError || 'Google sign-in is unavailable.'));
  }
  if (!hasNativeGoogleBridge()) {
    return Promise.reject(new Error('Native Android Google Sign-In bridge is unavailable.'));
  }

  if (pendingNativeReject) {
    pendingNativeReject(Object.assign(new Error('Google sign-in was interrupted by a new attempt.'), { code: 'native/cancelled' }));
    clearPendingNativeGoogleSignIn();
  }

  const firebaseAuth = auth;

  return new Promise<User>((resolve, reject) => {
    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearPendingNativeGoogleSignIn();
      reject(err);
    };

    pendingNativeReject = finishReject;
    pendingNativeTimeout = window.setTimeout(() => {
      finishReject(
        Object.assign(new Error('Google sign-in timed out. Please try again.'), {
          code: 'native/timeout',
        }),
      );
    }, 120_000);

    window.__byteAINativeGoogleResult = (result: NativeGoogleResult) => {
      if (settled) return;
      if (!result || result.error || !result.idToken) {
        const message = result?.error || 'Google sign-in did not return an ID token.';
        const err = Object.assign(new Error(message), result?.code ? { code: result.code } : {});
        finishReject(err);
        return;
      }

      const credential = GoogleAuthProvider.credential(result.idToken);
      signInWithCredential(firebaseAuth, credential)
        .then((userCredential) => {
          if (settled) return;
          settled = true;
          clearPendingNativeGoogleSignIn();
          resolve(userCredential.user);
        })
        .catch((err) => {
          finishReject(err instanceof Error ? err : new Error(formatFirebaseAuthError(err)));
        });
    };

    try {
      window.ByteAIAndroid!.signInWithGoogle();
    } catch (err) {
      finishReject(err instanceof Error ? err : new Error('Failed to start native Google Sign-In.'));
    }
  });
}

export async function signInWithGoogle(): Promise<{ redirected: boolean }> {
  if (!auth) {
    throw new Error(firebaseInitError || 'Google sign-in is unavailable on this browser.');
  }
  if (hasNativeAndroidBridgeObject()) {
    if (typeof window.ByteAIAndroid?.signInWithGoogle !== 'function') {
      throw new Error(
        'Native Android bridge (window.ByteAIAndroid) is present, but signInWithGoogle() is missing. Please update the ByteAI app.',
      );
    }
    await signInWithNativeGoogleBridge();
    return { redirected: false };
  }
  if (isEmbeddedWebView()) {
    throw new Error(
      'Google blocks sign-in inside embedded WebViews (disallowed_useragent). Open https://byte-stud.ai.studio in Chrome or sign in with your username/email and password.',
    );
  }

  try {
    await signInWithPopup(auth, googleAuthProvider, browserPopupRedirectResolver);
    return { redirected: false };
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithGoogleRedirect();
      return { redirected: true };
    }
    throw err;
  }
}

export async function resolveGoogleRedirectResult(): Promise<{
  user: User | null;
  error: string | null;
}> {
  if (!auth) return { user: null, error: null };
  if (hasNativeAndroidBridgeObject()) {
    return { user: auth.currentUser ?? null, error: null };
  }
  const hadPending = wasRedirectPending();
  try {
    const result = await getRedirectResult(auth, browserPopupRedirectResolver);
    if (result?.user) {
      setRedirectPending(false);
      return { user: result.user, error: null };
    }
    if (auth.currentUser) {
      setRedirectPending(false);
      return { user: auth.currentUser, error: null };
    }
    if (hadPending) {
      setRedirectPending(false);
      return {
        user: null,
        error:
          'Google redirect returned without a session. Your mobile browser may be blocking cross-site cookies/storage for ' +
          firebaseAuthDomain +
          '. Tap "Continue with Google" again or sign in with username/email and password.',
      };
    }
    return { user: null, error: null };
  } catch (err) {
    setRedirectPending(false);
    return { user: null, error: formatFirebaseAuthError(err) };
  }
}

let localSessionToken: string | null = null;
const sessionListeners = new Set<(active: boolean) => void>();

export function setLocalSessionToken(token: string | null) {
  localSessionToken = token;
  sessionListeners.forEach((cb) => cb(Boolean(token)));
}

export function getLocalSessionToken(): string | null {
  return localSessionToken;
}

export function onLocalSessionChange(cb: (active: boolean) => void): () => void {
  sessionListeners.add(cb);
  return () => {
    sessionListeners.delete(cb);
  };
}

export const logOut = async () => {
  setLocalSessionToken(null);
  try {
    window.ByteAIAndroid?.signOut?.();
  } catch {
    // Ignore bridge errors on logout
  }
  if (auth) {
    await signOut(auth).catch(() => {});
  }
};

export async function getAuthToken(): Promise<string> {
  if (localSessionToken) {
    return localSessionToken;
  }
  if (!auth) {
    throw new Error('Please sign in with your username/email and password to continue.');
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  return user.getIdToken();
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getAuthToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
