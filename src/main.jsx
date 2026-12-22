import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { notifyAppReadyOnNative } from './lib/updater';

// Tell @capgo/capacitor-updater immediately that this bundle booted cleanly;
// prevents rollback on healthy launches while allowing automatic rollback on crash.
notifyAppReadyOnNative();

// Ensure any legacy tile service worker is unregistered cleanly so OTA & WebView memory stay lean
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => reg.unregister().catch(() => {}));
    })
    .catch(() => {});
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
