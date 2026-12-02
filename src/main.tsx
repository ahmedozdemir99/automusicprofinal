import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Native service worker registration avoids a build-time virtual module
// dependency in Android wrapper builders. Web PWA builds still generate sw.js.
if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => {
    void (async () => {
      try {
        const url = new URL('sw.js', document.baseURI);
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok || !/(javascript|ecmascript)/i.test(response.headers.get('content-type') || '')) return;
        const registration = await navigator.serviceWorker.register(url);
        let applying = false;
        const notify = () => {
          if (!registration.waiting || !navigator.serviceWorker.controller) return;
          window.dispatchEvent(new CustomEvent('amp-pwa-update', {
            detail: { applyUpdate: () => {
              applying = true;
              registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
            } },
          }));
        };
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (applying) window.location.reload();
        });
        registration.addEventListener('updatefound', () => {
          registration.installing?.addEventListener('statechange', notify);
        });
        notify();
      } catch (error) {
        console.warn('Optional PWA registration unavailable:', error);
      }
    })();
  }, { once: true });
}

createRoot(document.getElementById('root')!).render(<App />);
