import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_STATIC=1 builds the browser-only public demo (GitHub Pages). BASE_PATH is its sub-path.
const isStatic = process.env.VITE_STATIC === '1';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
  define: {
    __BUILD__: JSON.stringify((process.env.GITHUB_SHA ?? 'local').slice(0, 7)),
    ...(isStatic ? { 'process.env': '{}' } : {}),
  },
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    proxy: {
      '/api': `http://localhost:${process.env.API_PORT ?? 3000}`,
    },
  },
  build: {
    outDir: process.env.OUT_DIR ?? 'dist',
    emptyOutDir: true,
  },
});
