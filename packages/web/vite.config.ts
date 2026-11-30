import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwind()],
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900, target: 'es2023' },
  server: { port: 4401, proxy: { '/api': { target: 'http://localhost:4400' } } },
});
