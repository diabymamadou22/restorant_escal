import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

try {
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    registerSW({
      immediate: true,
      onRegisterError(err) {
        console.warn('SW registration skipped:', err);
      },
    });
  }
} catch (err) {
  console.warn('SW init skipped:', err);
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    const key = 'tf_chunk_reload_once';
    if (!window.sessionStorage.getItem(key)) {
      window.sessionStorage.setItem(key, '1');
      window.location.reload();
    }
  });

  const recoverFromFirestoreAssertion = (message: string) => {
    if (
      !message.includes('FIRESTORE') ||
      !message.includes('INTERNAL ASSERTION FAILED') ||
      (!message.includes('ca9') && !message.includes('b815'))
    ) {
      return;
    }
    const key = 'tf_firestore_recover_at';
    const last = Number(window.sessionStorage.getItem(key) || '0');
    const now = Date.now();
    if (now - last > 60_000) {
      window.sessionStorage.setItem(key, String(now));
      window.location.reload();
    }
  };

  window.addEventListener('error', (event) => {
    recoverFromFirestoreAssertion(String(event.message || event.error?.message || ''));
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    recoverFromFirestoreAssertion(msg);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
