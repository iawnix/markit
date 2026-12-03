import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: '../../dist/desktop',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-codemirror-core': ['@codemirror/state', '@codemirror/view'],
          'vendor-codemirror-lang': ['@codemirror/language', '@codemirror/commands', '@codemirror/search', '@codemirror/lang-markdown', '@lezer/markdown', '@lezer/highlight'],
          'vendor-markdown': ['markdown-it', 'markdown-it-footnote'],
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 5174, strictPort: true, fs: { allow: ['../..'] } },
});
