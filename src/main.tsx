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

createRoot(document.getElementById('root')!).render(<App />);
