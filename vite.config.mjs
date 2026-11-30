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
// Security: Strict localhost CORS + Firebase token & Owner role enforcement on POST
function backendMapsPlugin(env = {}) {
  let runtimeKey =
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
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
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

        if (req.method === 'POST') {
          const authHeader = req.headers.authorization || '';
          const firebaseApiKey = env.VITE_FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY;
          const projectId = env.VITE_FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;

          if (!firebaseApiKey || !projectId || !authHeader.startsWith('Bearer ')) {
            res.statusCode = 401;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'Unauthorized: Bearer token and Firebase env required' }));
          }

          const idToken = authHeader.slice('Bearer '.length).trim();
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', async () => {
            try {
              const lookupRes = await fetch(
                `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ idToken })
                }
              );
              if (!lookupRes.ok) {
                res.statusCode = 401;
                res.setHeader('Content-Type', 'application/json');
                return res.end(JSON.stringify({ error: 'Invalid Firebase authentication token' }));
              }
              const lookupData = await lookupRes.json();
              const email = lookupData?.users?.[0]?.email?.toLowerCase()?.trim();
              if (!email) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                return res.end(JSON.stringify({ error: 'Forbidden' }));
              }

              const profileRes = await fetch(
                `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/users/${encodeURIComponent(email)}`,
                { headers: { 'Authorization': `Bearer ${idToken}` } }
              );
              const profileDoc = profileRes.ok ? await profileRes.json() : null;
              const role = profileDoc?.fields?.role?.stringValue?.toLowerCase();
              if (!['owner', 'superadmin'].includes(role)) {
                res.statusCode = 403;
                res.setHeader('Content-Type', 'application/json');
                return res.end(JSON.stringify({ error: 'Forbidden: Only platform owners can update Maps API config' }));
              }

              const data = JSON.parse(body || '{}');
              if (data.apiKey && typeof data.apiKey === 'string') {
                const trimmed = data.apiKey.trim();
                if (/^AIza[0-9A-Za-z-_]{35}$/.test(trimmed)) {
                  runtimeKey = trimmed;
                } else {
                  res.statusCode = 400;
                  res.setHeader('Content-Type', 'application/json');
                  return res.end(JSON.stringify({ error: 'Invalid Google Maps API key format' }));
                }
              } else if (data.apiKey === '') {
                runtimeKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY || '';
              }
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  success: true,
                  message: 'Google Maps API key saved in development server logic successfully',
                  source: 'vite_dev_server'
                })
              );
            } catch {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'Invalid payload' }));
            }
          });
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
