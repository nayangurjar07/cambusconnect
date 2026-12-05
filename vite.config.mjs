import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const ALLOWED_DEV_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
]);

const LOCALHOST_SUBDOMAIN_RE = /^http:\/\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.localhost:(5173|3000)$/i;
const LAN_DEV_ORIGIN_RE = /^http:\/\/(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/;

// Backend logic plugin to serve Google Maps configuration during local Vite development
// Security: Strict localhost CORS + Firebase Bearer token enforcement, never editable via UI
function backendMapsPlugin(env = {}) {
  const runtimeKey =
    env.GOOGLE_MAPS_API_KEY ||
    env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    '';

  return {
    name: 'backend-maps-api',
    configureServer(server) {
      server.middlewares.use('/api/maps-config', (req, res) => {
        const origin = req.headers.origin;
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

        if (origin) {
          if (ALLOWED_DEV_ORIGINS.has(origin) || LOCALHOST_SUBDOMAIN_RE.test(origin) || LAN_DEV_ORIGIN_RE.test(origin)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
          } else {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Forbidden: Origin not authorized' }));
          }
        }

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          return res.end();
        }

        if (req.method === 'GET') {
          const authHeader = req.headers.authorization || '';
          if (!authHeader.startsWith('Bearer ')) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Unauthorized: Sign in required' }));
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              success: Boolean(runtimeKey),
              apiKey: runtimeKey,
              provider: 'google_maps',
              libraries: ['geometry'],
              source: 'vite_dev_server'
            })
          );
          return;
        }

        res.statusCode = 405;
        res.end();
      });

      // Route /api/save-settings, /api/bus-location, and /api/sync-claims directly during Vite dev without requiring separate server.js
      for (const apiKey of [
        'GOOGLE_MAPS_API_KEY',
        'ENCRYPTION_KEY',
        'MAPMYINDIA_API_KEY',
        'MAPMYINDIA_CLIENT_SECRET',
        'FIREBASE_PROJECT_ID',
        'FIREBASE_CLIENT_EMAIL',
        'FIREBASE_PRIVATE_KEY',
        'DEFAULT_TENANT_ID'
      ]) {
        if (env[apiKey] && !process.env[apiKey]) {
          process.env[apiKey] = env[apiKey];
        }
      }
      for (const routeName of ['save-settings', 'bus-location', 'sync-claims']) {
        server.middlewares.use(`/api/${routeName}`, (req, res) => {
          for (const [k, v] of Object.entries(env)) {
            if (k.startsWith('VITE_') && !process.env[k]) {
              process.env[k] = v;
            }
          }
          const parsedUrl = new URL(req.url || '/', 'http://localhost:5173');
          req.query = Object.fromEntries(parsedUrl.searchParams.entries());
          res.status = function (code) {
            if (!this.headersSent) this.statusCode = code;
            return this;
          };
          res.json = function (data) {
            if (!this.headersSent) this.setHeader('Content-Type', 'application/json; charset=utf-8');
            this.end(JSON.stringify(data));
            return this;
          };

          let bodyBytes = 0;
          let rawBody = '';
          let tooLarge = false;
          req.on('data', (chunk) => {
            if (tooLarge) return;
            bodyBytes += chunk.length;
            if (bodyBytes > 64 * 1024) {
              tooLarge = true;
              res.status(413).json({ error: 'Payload Too Large' });
              req.destroy();
              return;
            }
            rawBody += chunk;
          });
          req.on('end', async () => {
            if (tooLarge || res.writableEnded) return;
            try {
              req.body = rawBody ? JSON.parse(rawBody) : {};
            } catch {
              return res.status(400).json({ error: 'Invalid JSON request body' });
            }
            try {
              const mod = await import(`./api/${routeName}.js`);
              const handler = mod.default || mod;
              await handler(req, res);
            } catch (err) {
              console.error(`[Vite Dev API] /api/${routeName} error:`, err);
              if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
            }
          });
        });
      }
    }
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      backendMapsPlugin(env),
    ],
    build: {
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react') || id.includes('react-dom') || id.includes('react-router')) {
                return 'vendor-react';
              }
              if (id.includes('firebase')) {
                return 'vendor-firebase';
              }
              if (id.includes('lucide-react')) {
                return 'vendor-icons';
              }
              if (id.includes('html5-qrcode') || id.includes('jsqr') || id.includes('pngjs') || id.includes('qrcode')) {
                return 'vendor-scanner';
              }
              return 'vendor-utils';
            }
          },
        },
      },
      chunkSizeWarningLimit: 600,
    },
    oxc: {
      drop: mode === 'production' ? ['console', 'debugger'] : [],
    },
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
  };
});
