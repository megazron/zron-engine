import { defineConfig } from 'vite';

// Library build used when the engine is installed from git (npm runs `prepare`).
export default defineConfig({
  build: {
    outDir: 'lib',
    emptyOutDir: false,
    sourcemap: true,
    lib: { entry: 'src/engine/index.ts', formats: ['es'], fileName: () => 'zron.js' },
    rollupOptions: { external: [/^three/, '@dimforge/rapier3d-compat'] },
  },
});
