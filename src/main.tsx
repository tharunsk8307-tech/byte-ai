import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({ immediate: true });
  } catch {
    // Ignore service worker registration errors in restricted WebViews
  }
}

function showFatalFallback(message: string) {
  const root = document.getElementById('root');
  if (!root) return;
  root.replaceChildren();

  const wrap = document.createElement('div');
  wrap.style.cssText =
    'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#090D16;color:#F8FAFC;font-family:system-ui,-apple-system,sans-serif;';

  const card = document.createElement('div');
  card.style.cssText =
    'width:100%;max-width:420px;border:1px solid rgba(255,255,255,0.12);border-radius:16px;background:#12101F;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,0.5);';

  const label = document.createElement('p');
  label.textContent = 'ByteAI · Startup Error';
  label.style.cssText = 'margin:0;font-size:12px;font-weight:600;color:#FB7185;letter-spacing:0.06em;text-transform:uppercase;';

  const title = document.createElement('h1');
  title.textContent = 'Unable to load ByteAI';
  title.style.cssText = 'margin:8px 0 0;font-size:20px;font-weight:700;color:#FFFFFF;';

  const detail = document.createElement('pre');
  detail.textContent = message;
  detail.style.cssText =
    'margin:14px 0 0;padding:12px;border-radius:10px;border:1px solid rgba(255,255,255,0.1);background:rgba(0,0,0,0.4);color:#FECDD3;font-size:12px;white-space:pre-wrap;word-break:break-word;max-height:160px;overflow:auto;';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'Reload Page';
  btn.style.cssText =
    'margin-top:18px;width:100%;border:0;border-radius:12px;background:#7C5CFF;color:#FFFFFF;padding:12px 16px;font-size:14px;font-weight:600;cursor:pointer;';
  btn.addEventListener('click', () => window.location.reload());

  card.append(label, title, detail, btn);
  wrap.append(card);
  root.append(wrap);
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root element in index.html');
}

try {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>,
  );
} catch (err) {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  showFatalFallback(msg);
}
