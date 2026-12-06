import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Node's process.env, typed locally so the config type-checks without @types/node.
declare const process: { env: Record<string, string | undefined> };

/**
 * Link previews (WhatsApp, Facebook, X…) need ABSOLUTE https URLs for og:image / og:url.
 * Resolved at build time from SITE_URL, or Vercel's system env vars
 * (VERCEL_PROJECT_PRODUCTION_URL for the production domain, VERCEL_URL for previews).
 */
function siteUrlPlugin(): Plugin {
  const host =
    process.env.SITE_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    '';
  const siteUrl = host ? (host.startsWith('http') ? host : `https://${host}`).replace(/\/+$/, '') : '';
  return {
    name: 'folio-site-url',
    transformIndexHtml(html) {
      return html.replace(/%SITE_URL%/g, siteUrl);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), siteUrlPlugin()],
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
});
