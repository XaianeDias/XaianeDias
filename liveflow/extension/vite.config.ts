import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Build multi-página: painel (app), popup, página de saída (output) e service worker.
// base './' para que os assets funcionem tanto em chrome-extension:// quanto
// servidos pelo LiveFlow Bridge (http://127.0.0.1:17890/output.html).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome110',
    sourcemap: false,
    rollupOptions: {
      input: {
        app: resolve(__dirname, 'app.html'),
        popup: resolve(__dirname, 'popup.html'),
        output: resolve(__dirname, 'output.html'),
        background: resolve(__dirname, 'src/background.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  test: {
    environment: 'node',
  },
} as any);
