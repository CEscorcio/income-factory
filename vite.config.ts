import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Published by GitHub Pages at https://cescorcio.github.io/income-factory/.
export default defineConfig({
  base: '/income-factory/',
  plugins: [react()],
  build: { target: 'es2020', sourcemap: true, chunkSizeWarningLimit: 800 },
});
