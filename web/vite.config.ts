import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': path.resolve(__dirname, '../shared') } },
  publicDir: false,
  build: { outDir: 'dist-app', emptyOutDir: true, rollupOptions: { input: path.resolve(__dirname, 'app.html') } },
  server: { fs: { allow: [path.resolve(__dirname, '..')] } },
});
