import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // Trips live in the browser per address, so always serve from the same one.
  server: { port: 5188, strictPort: true },
  preview: { port: 5188, strictPort: true },
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1400 },
});
