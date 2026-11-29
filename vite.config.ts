import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// `vite build --mode native` builds the Android app's bundle (dist-native): everything ships
// inside the APK, so no service worker (it would only serve stale files after an app update).
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    mode !== 'native' &&
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        manifest: false, // served from public/manifest.webmanifest
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}', 'data/bible/bsb.json'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        },
        devOptions: { enabled: false, type: 'module' },
      }),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
  server: { host: true },
  // Lets several dev servers run side by side without sharing a dependency cache.
  cacheDir: process.env.SELAH_VITE_CACHE || 'node_modules/.vite',
}));
