import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build dashboard` runs with root = dashboard/; output lands in <repo>/dist/dashboard.
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../dist/dashboard', emptyOutDir: true },
});
