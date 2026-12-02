import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { audio } from './audio/engine';
// diagnostics hook (read-only use in tests and the browser console)
(window as unknown as { maestroAudio: typeof audio }).maestroAudio = audio;
import './tokens.css';
import './styles.css';
import './landing.css';
import './app-theme.css';
import './ui/theme';
import { isNativeApp } from './native/bridge';
if (isNativeApp) document.documentElement.classList.add('native');
import { installTooltips } from './ui/tooltip';
installTooltips();


createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Offline support when served over http(s) (npm run build / preview). The single-file build needs no service worker.
// (not inside the phone app: it carries its own copy of every file)
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !import.meta.env.DEV && !location.hostname.startsWith('appassets.')) {
  fetch('./sw.js', { method: 'HEAD' }).then((r) => { if (r.ok) navigator.serviceWorker.register('./sw.js').catch(() => {}); }).catch(() => {});
}
