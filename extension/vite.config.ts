import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react-swc';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      input: {
        sidepanel: resolve(import.meta.dirname, 'sidepanel.html'),
        emptySpace: resolve(import.meta.dirname, 'empty-space.html'),
        commandBar: resolve(import.meta.dirname, 'command-bar.html'),
        onboarding: resolve(import.meta.dirname, 'onboarding.html'),
        guide: resolve(import.meta.dirname, 'guide.html'),
        tabSwitcher: resolve(import.meta.dirname, 'tab-switcher.html'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
