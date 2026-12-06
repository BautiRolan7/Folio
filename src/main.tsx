import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

declare global {
  interface Window {
    __folioSplash?: { set: (p: number) => void; finish: () => void };
    /** True once the splash screen has finished (also announced via the `folio:ready` event). */
    __folioReady?: boolean;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

/** Resolves when the image behind a CSS `background-image: url(...)` has loaded. */
function waitForBackground(attempt = 0): Promise<void> {
  const el = document.querySelector('.app-background');
  // The first React commit may land a frame later: retry briefly until the element exists.
  if (!el) {
    return attempt < 30
      ? new Promise((r) => requestAnimationFrame(() => r(waitForBackground(attempt + 1))))
      : Promise.resolve();
  }
  const match = /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(el).backgroundImage);
  if (!match) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = match[1];
  });
}

// Hide the splash once the app has painted, fonts are ready and the background is loaded.
window.__folioSplash?.set(0.55);
requestAnimationFrame(() => {
  window.__folioSplash?.set(0.65);
  const fonts = document.fonts?.ready.then(() => window.__folioSplash?.set(0.8)) ?? Promise.resolve();
  const bg = waitForBackground().then(() => window.__folioSplash?.set(0.85));
  void Promise.all([fonts, bg]).then(() => window.__folioSplash?.finish());
});
