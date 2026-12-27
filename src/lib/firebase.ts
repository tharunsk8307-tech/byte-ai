import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let app: FirebaseApp | null = null;
let initializedAuth: Auth | null = null;
let initError: string | null = null;

try {
  if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId) {
    throw new Error('Firebase configuration is missing required keys.');
  }
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  initializedAuth = getAuth(app);
} catch (err) {
  initError = err instanceof Error ? err.message : 'Unable to initialize Firebase Authentication.';
  console.error('Firebase client initialization failed:', err);
}

export const auth: Auth | null = initializedAuth;
export const firebaseInitError: string | null = initError;
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => {
  if (!auth) {
    return Promise.reject(
      new Error(firebaseInitError || 'Google sign-in is unavailable on this browser.'),
    );
  }
  return signInWithPopup(auth, googleAuthProvider);
};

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
