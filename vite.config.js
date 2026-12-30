import { defineConfig } from 'vite';
// GitHub Pages serves the site under /Skyrend-Awakening-/; Capacitor loads from a local origin.
export default defineConfig(({ mode }) => defineConfig({
  base: mode === 'capacitor' ? './' : (process.env.BASE_PATH ?? '/Skyrend-Awakening-/'),
  build: { target: 'es2022', assetsInlineLimit: 0, sourcemap: false, chunkSizeWarningLimit: 1500, modulePreload: { polyfill: false } },
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] }
}));
