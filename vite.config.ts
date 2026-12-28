import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  test: { root: '.', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node' },
} as any);
