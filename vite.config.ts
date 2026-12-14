import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = `http://localhost:${process.env.PORT ?? 5174}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: API, timeout: 0, proxyTimeout: 0 }, '/fonts': API },
  },
  build: { outDir: 'dist', chunkSizeWarningLimit: 1500 },
});
