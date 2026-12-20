import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { PurgeCSS } from 'purgecss';
import { STORE_CONFIG } from './server/api.js';
import { buildHomeHeadTags, injectRouteHints } from './server/compression.js';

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

function prerenderHomeRouteHints() {
  return {
    name: 'prerender-home-route-hints',
    apply: 'build',
    closeBundle() {
      const distDir = path.join(ROOT_DIR, 'dist');
      const htmlPath = path.join(distDir, 'index.html');
      const manifestPath = path.join(distDir, 'manifest.json');
      if (!fs.existsSync(htmlPath) || !fs.existsSync(manifestPath)) return;

      const baseHtml = fs.readFileSync(htmlPath, 'utf8');
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const headTags = buildHomeHeadTags(manifest, STORE_CONFIG.hero.image);
      const html = injectRouteHints(baseHtml, {
        headTags,
        bootstrapData: { config: STORE_CONFIG },
      });
      fs.writeFileSync(htmlPath, html, 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [react(), purgeBootstrapCss(), inlineBuiltCss(), prerenderHomeRouteHints()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    manifest: 'manifest.json',
  },
  server: {
    // `npm run dev` serves the UI; run `npm run build && npm start` in another terminal for the API.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
