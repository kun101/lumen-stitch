import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { PurgeCSS } from 'purgecss';

const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));

function purgeBootstrapCss() {
  return {
    name: 'purge-bootstrap-css',
    apply: 'build',
    async transform(code, id) {
      const cleanId = id.split('?')[0].replace(/\\/g, '/');
      if (!cleanId.endsWith('/bootstrap/dist/css/bootstrap.css')) return null;
      const [result] = await new PurgeCSS().purge({
        content: [
          path.join(ROOT_DIR, 'index.html'),
          path.join(ROOT_DIR, 'src/**/*.{js,jsx}'),
        ],
        css: [{ raw: code }],
        safelist: {
          standard: ['active', 'selected', 'is-scrolled', 'ok', 'error', 'reveal', 'is-visible'],
        },
      });
      return { code: result.css, map: null };
    },
  };
}

export default defineConfig({
  plugins: [react(), purgeBootstrapCss()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    // Readable output makes production issues easier to debug.
    minify: false,
    cssMinify: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 10000,
  },
  server: {
    // `npm run dev` serves the UI; run `npm run build && npm start` in another terminal for the API.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
