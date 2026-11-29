import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// The whole public site is one multi-page build: product site, docs, editor, player and samples.
const pages = {
  site: 'index.html',
  editor: 'editor/index.html',
  player: 'player/index.html',
  courtyard: 'samples/courtyard/index.html',
  vault: 'samples/vault/index.html',
  'sample-ai': 'samples/ai/index.html',
  'sample-particles': 'samples/particles/index.html',
  'sample-character': 'samples/character/index.html',
  terrain: 'samples/terrain/index.html',
  materials: 'samples/materials/index.html',
  stress: 'samples/stress/index.html',
  'ex-platformer': 'examples/platformer/index.html',
  'ex-arena': 'examples/arena/index.html',
  'ex-topple': 'examples/topple/index.html',
  'ex-racer': 'examples/racer/index.html',
  'ex-explore': 'examples/explore/index.html',
  'ex-generated': 'examples/generated/index.html',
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
  // the on-device model runs in a module worker (WebLLM is loaded there, only when someone turns it on)
  worker: { format: 'es' },
  server: { port: 5190 },
});
