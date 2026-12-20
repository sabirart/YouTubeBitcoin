import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// The version shown on the About page: the desktop app's version, or this package's own if the desktop folder is missing.
function appVersion(): string {
  for (const f of ['../desktop/package.json', './package.json']) {
    try { return JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')).version as string; } catch { /* try the next */ }
  }
  return '1.0.0';
}

// In dev the UI runs on :5173 and proxies /api (including the SSE stream) to the server on :3001.
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(appVersion()) },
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
