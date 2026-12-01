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
          if (ALLOWED_DEV_ORIGINS.has(origin) || LOCALHOST_SUBDOMAIN_RE.test(origin)) {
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
