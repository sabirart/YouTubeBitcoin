import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev the UI runs on :5173 and proxies /api (including the SSE stream) to the server on :3001.
export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022',          // the app runs in current Chromium: no old-browser helper code
    cssMinify: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // Libraries change rarely: keeping them in their own files lets the browser cache them across updates.
        manualChunks: { react: ['react', 'react-dom'], motion: ['framer-motion'] },
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:3001', changeOrigin: false } },
  },
});
