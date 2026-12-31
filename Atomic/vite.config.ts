import { defineConfig, normalizePath } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { createRequire } from 'node:module';
import path from 'node:path';

const projectRequire = createRequire(path.join(__dirname, 'package.json'));
const pdfWorker = projectRequire.resolve('pdfjs-dist/build/pdf.worker.min.mjs', { paths: [projectRequire.resolve('react-pdf')] });

export default defineConfig({
  plugins: [react()],
  resolve: { alias: [{ find: /^@atomic\/pdf-worker(?=\?|$)/, replacement: normalizePath(pdfWorker) }] },
  optimizeDeps: { exclude: ['@atomic/pdf-worker', '@atomic/pdf-worker?url'] },
  root: './',
  base: '/',
  server: {
    host: '127.0.0.1',
    strictPort: true,
    fs: { strict: true, deny: ['.env', '.env.*', '**/.git/**', '**/*.{pem,key,crt}'] },
    proxy: {
      '/api': 'http://localhost:3088',
      '/socket.io': {
        target: 'http://localhost:3088',
        ws: true,
      },
    },
  },
  build: {
    outDir: '../service/public',
    emptyOutDir: true,
    rollupOptions: {
      input: 'index.html'
    }
  }
});
