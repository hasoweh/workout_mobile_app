import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// Relative base so the build works on GitHub Pages (served from /<repo>/) or any static host.
export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Workout Tracker',
        short_name: 'Workouts',
        description: 'Offline workout logger with progress tracking',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0e1013',
        theme_color: '#0e1013',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,ico,txt}'],
        // Exercise demos (26 MB) are not part of the app download: each file is kept once it was used. See src/lib/demos.ts.
        runtimeCaching: [{
          urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/demos/v1/'),
          handler: 'CacheFirst',
          // ignoreVary: images are requested with other headers than the bulk download that stored them.
          options: { cacheName: 'exercise-demos', cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } },
        }],
      },
    }),
  ],
});
