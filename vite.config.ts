import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Node's process.env, typed locally so the config type-checks without @types/node.
declare const process: { env: Record<string, string | undefined> };

/**
 * Link previews (WhatsApp, Facebook, X…) need ABSOLUTE https URLs for og:image / og:url.
 * Resolved at build time: SITE_URL if set, otherwise the public production domain.
 * (Vercel's VERCEL_PROJECT_PRODUCTION_URL is not used: it can keep pointing to an old domain.)
 */
const PRODUCTION_SITE = 'https://folioconv.vercel.app';

function siteUrlPlugin(): Plugin {
  const host = process.env.SITE_URL || PRODUCTION_SITE;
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
