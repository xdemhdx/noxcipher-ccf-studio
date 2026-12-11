import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The optional API test proxy (server/proxy.mjs) listens on 127.0.0.1 only.
// Dev and preview servers forward /api/proxy to it, so only one port is exposed.
const PROXY_TARGET = process.env.CCF_PROXY_URL ?? 'http://127.0.0.1:8787';
const proxy = { '/api': { target: PROXY_TARGET, changeOrigin: false } };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: '0.0.0.0', port: 5173, proxy, allowedHosts: true },
  preview: { host: '0.0.0.0', port: 4173, proxy, allowedHosts: true },
  build: { chunkSizeWarningLimit: 4000, sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
