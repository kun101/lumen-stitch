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

function inlineBuiltCss() {
  return {
    name: 'inline-built-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx?.bundle) return html;
        return html.replace(/<link\b[^>]*>/gi, (tag) => {
          if (!/\brel=(['"])stylesheet\1/i.test(tag)) return tag;
          const hrefMatch = tag.match(/\bhref=(['"])(\/assets\/index-[^'"]+\.css)\1/i);
          if (!hrefMatch) return tag;

          const href = hrefMatch[2];
          const assetKey = href.replace(/^\//, '');
          const asset = ctx.bundle[assetKey];
          if (!asset || asset.type !== 'asset') return tag;

          const rawCss = typeof asset.source === 'string'
            ? asset.source
            : Buffer.from(asset.source).toString('utf8');
          const safeCss = rawCss.replace(/<\/style/gi, '<\\/style');

          return [
            `<style>${safeCss}</style>`,
            `<link rel="stylesheet" href="${href}" media="print" onload="this.media='all'">`,
            `<noscript><link rel="stylesheet" href="${href}"></noscript>`,
          ].join('\n    ');
        });
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), purgeBootstrapCss(), inlineBuiltCss()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
  },
  server: {
    // `npm run dev` serves the UI; run `npm run build && npm start` in another terminal for the API.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
