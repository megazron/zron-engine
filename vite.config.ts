import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The whole public site is one multi-page build: product site, docs, editor, player and samples.
const pages = {
  site: 'index.html',
  editor: 'editor/index.html',
  player: 'player/index.html',
  courtyard: 'samples/courtyard/index.html',
  vault: 'samples/vault/index.html',
};

export default defineConfig({
  base: './',
  resolve: { alias: { 'zron-engine': resolve(__dirname, 'src/engine/index.ts') } },
  build: {
    target: 'es2022',
    outDir: 'dist',
    manifest: 'zron-manifest.json',
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, resolve(__dirname, v)])) },
  },
  server: { port: 5190 },
});
