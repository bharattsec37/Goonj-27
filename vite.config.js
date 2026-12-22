import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Local dev & preview middleware that executes Vercel /api/* handlers
 * directly inside `npm run dev` (port 5173) and `npm run preview` (port 4173).
 * Does not affect the production static bundle in `dist/`.
 */
function localVercelApiPlugin() {
  function attachApiMiddleware(middlewares) {
    middlewares.use(async (req, res, next) => {
      const url = req.url || '';
      if (!url.startsWith('/api/') && url !== '/api') {
        return next();
      }

      try {
        // Parse query parameters
        const parsedUrl = new URL(url, 'http://localhost');
        req.query = Object.fromEntries(parsedUrl.searchParams.entries());

        // Read request body for non-GET/HEAD requests
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          const chunks = [];
          for await (const chunk of req) {
            chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
          }
          const rawBuf = Buffer.concat(chunks);
          req.rawBody = rawBuf;

          const ct = String(req.headers['content-type'] || '').toLowerCase();
          if (ct.includes('application/json')) {
            const text = rawBuf.toString('utf8').trim();
            req.body = text ? JSON.parse(text) : {};
          } else {
            req.body = {};
          }
        }

        // Polyfill Vercel/Express response helpers on Node's ServerResponse
        res.status = (code) => {
          res.statusCode = code;
          return res;
        };
        res.json = (payload) => {
          if (!res.getHeader('Content-Type')) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
          }
          res.end(JSON.stringify(payload));
          return res;
        };
        res.send = (payload) => {
          if (Buffer.isBuffer(payload) || payload instanceof Uint8Array) {
            res.end(payload);
          } else if (typeof payload === 'object' && payload !== null) {
            return res.json(payload);
          } else {
            res.end(String(payload ?? ''));
          }
          return res;
        };

        const { default: apiHandler } = await import('./api/index.js');
        await apiHandler(req, res);
      } catch (err) {
        console.error('[vite-api]', err);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({
            ok: false,
            code: 'LOCAL_API_ERROR',
            message: err?.message || 'Local API handler error.',
          }));
        }
      }
    });
  }

  return {
    name: 'goonj-local-vercel-api',
    configureServer(server) {
      attachApiMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachApiMiddleware(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Load ALL .env variables (including non-VITE_ server keys) into process.env for local /api/*
  const env = loadEnv(mode, process.cwd(), '');
  for (const [k, v] of Object.entries(env)) {
    if (process.env[k] === undefined && v !== '') {
      process.env[k] = v;
    }
  }

  return {
    server: {
      host: true, // Bind IPv4 (127.0.0.1) + IPv6 (::1) + LAN so localhost never refuses connection on Windows
      port: 5173,
    },

    preview: {
      host: true, // Bind IPv4 (127.0.0.1) + IPv6 (::1) + LAN on port 4173
      port: 4173,
    },

    plugins: [
      localVercelApiPlugin(),
      react(),

      VitePWA({
        registerType: 'prompt',
        strategies: 'generateSW',

        workbox: {
          // Precache app shell only — exclude admin chunk and qr-scanner worker (served from /public)
          globPatterns: ['**/*.{html,js,css,ico,svg}'],
          globIgnores:  ['**/admin-*.js', '**/qr-scanner*'],

          // Offline navigation fallback
          navigateFallback: '/offline.html',
          navigateFallbackDenylist: [/^\/api\//],

          runtimeCaching: [
            // Network-first for public API
            {
              urlPattern: /^\/api\/public\//,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api-public',
                networkTimeoutSeconds: 5,
                expiration: { maxEntries: 10, maxAgeSeconds: 60 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            // Gallery images from Supabase storage — CacheFirst, 60 entries, 30 days
            {
              urlPattern: /\/storage\/v1\/object\/public\//,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gallery-images',
                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            // Static photos in /photos/
            {
              urlPattern: /\/photos\//,
              handler: 'CacheFirst',
              options: {
                cacheName: 'static-photos',
                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],

          skipWaiting:  false,
          clientsClaim: false,
        },

        manifest: {
          name:             'Goonj Pass',
          short_name:       'Goonj',
          description:      'QR entry pass — Goonj Around the World cultural fest',
          start_url:        '/',
          scope:            '/',
          display:          'standalone',
          orientation:      'portrait',
          theme_color:      '#1b2a4a',
          background_color: '#ffffff',
          lang:             'en',
          icons: [
            { src: '/icons/icon-192.png',          sizes: '192x192', type: 'image/png', purpose: 'any'      },
            { src: '/icons/icon-512.png',          sizes: '512x512', type: 'image/png', purpose: 'any'      },
            { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },

        devOptions: { enabled: false },
      }),
    ],

    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/src/admin/')) return 'admin';
          },
        },
      },
      chunkSizeWarningLimit: 500,
    },
  };
});
