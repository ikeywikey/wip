import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: '/wip/',
  build: {
    target: 'safari18',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        spike: resolve(import.meta.dirname, 'spike/index.html'),
      },
    },
  },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
});
