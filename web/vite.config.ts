import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@tokens': fileURLToPath(new URL('../design-system/nexa', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // tokens.css lives in ../design-system (single source of truth)
    fs: { allow: ['..'] },
    // The FastAPI backend (uv run nexa-dev). Same origin for the browser, so session cookies just work.
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } },
  },
});
