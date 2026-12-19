import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
