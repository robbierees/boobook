import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: {
    outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1500,
    // React and the chart library change rarely, so they get their own files: an update to Boobook then re-downloads only Boobook's own code
    rollupOptions: { output: { manualChunks: (id: string) => (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id) ? 'react' : /node_modules[\\/](lightweight-charts|fancy-canvas)[\\/]/.test(id) ? 'charts' : undefined) } },
  },
  test: { root: '.', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], environment: 'node', testTimeout: 30000, hookTimeout: 30000 },
} as any);
