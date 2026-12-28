import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
    },
  },

  preview: {
    host: true,
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
      },
    },
  },

  plugins: [
    react(),

    VitePWA({
      registerType: 'prompt',
      strategies: 'generateSW',
      includeAssets: ['icons/logo-64.png'],

      workbox: {
        // Precache app shell only — exclude admin, booth, excel parser, and qr-scanner chunks
        globPatterns: ['**/*.{html,js,css,ico,svg}'],
        globIgnores: ['**/admin-*.js', '**/booth-*.js', '**/excel-*.js', '**/qr-scanner*'],

        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],

        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              (url.pathname.startsWith('/api/public/') || url.pathname === '/api/frames'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-public',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 15, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/storage/v1/object/public/frames/') ||
              url.pathname.startsWith('/api/frames/asset/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'frames-images',
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.includes('/storage/v1/object/public/gallery/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'gallery-images',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/photos/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'static-photos',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],

        skipWaiting: false,
        clientsClaim: true,
      },

      manifest: {
        name: 'Goonj Pass',
        short_name: 'Goonj',
        description: 'College cultural fest QR entry pass',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#1b2a4a',
        background_color: '#ffffff',
        lang: 'en',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/icon-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },

      devOptions: { enabled: false },
    }),
  ],

  build: {
    rollupOptions: {
      output: {
        chunkFileNames(chunkInfo) {
          if (chunkInfo.name === 'AdminApp') return 'assets/admin-[hash].js';
          if (chunkInfo.name === 'PhotoBooth') return 'assets/booth-[hash].js';
          const moduleIds = chunkInfo.moduleIds || [];
          if (moduleIds.some((m) => m.includes('read-excel-file'))) {
            return 'assets/excel-[hash].js';
          }
          return 'assets/[name]-[hash].js';
        },
      },
    },
    chunkSizeWarningLimit: 500,
  },
});
