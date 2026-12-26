import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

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
  await signOut(auth);
};

export async function getAuthToken(): Promise<string> {
  if (localSessionToken) {
    return localSessionToken;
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
