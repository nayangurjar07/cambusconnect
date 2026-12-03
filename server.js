// server.js - Hardened local production/preview HTTP server for Cambus Connect
const http = require('http');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const PORT = process.env.PORT || 3000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 180;
const MAX_BODY_BYTES = 64 * 1024; // 64KB cap
const rateLimitBuckets = new Map();

const DIST_DIR = path.join(__dirname, 'dist');
const USE_DIST = fs.existsSync(path.join(DIST_DIR, 'index.html'));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

function evictExpiredBuckets(now = Date.now()) {
  for (const [k, b] of rateLimitBuckets.entries()) {
    if (now >= b.resetAt) rateLimitBuckets.delete(k);
  }
}

const cleanupInterval = setInterval(() => evictExpiredBuckets(), RATE_LIMIT_WINDOW_MS);
if (typeof cleanupInterval.unref === 'function') {
  cleanupInterval.unref();
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
}

function getClientKey(req) {
  const remoteIp = req.socket?.remoteAddress || 'unknown';
  return `${remoteIp}:${(req.headers.host || 'unknown').toLowerCase()}`;
}

function applyRateLimit(req, res) {
  const key = getClientKey(req);
  const now = Date.now();

  if (rateLimitBuckets.size > 5000) {
    evictExpiredBuckets(now);
  }

  let bucket = rateLimitBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  }

  bucket.count += 1;
  rateLimitBuckets.set(key, bucket);

  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, RATE_LIMIT_MAX_REQUESTS - bucket.count)));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

  if (bucket.count > RATE_LIMIT_MAX_REQUESTS) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.statusCode = 429;
    res.setHeader('Retry-After', String(retryAfter));
    res.end('Too many requests. Please try again later.');
    return false;
  }

  return true;
}

const server = http.createServer((req, res) => {
  setSecurityHeaders(res);

  if (!applyRateLimit(req, res)) {
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
  } catch {
    res.statusCode = 400;
    res.end('Bad Request');
    return;
  }

  console.log(`[Request] ${req.method} ${parsedUrl.pathname}`);

  // API endpoint router
  if (parsedUrl.pathname.startsWith('/api/')) {
    const apiDir = path.resolve(__dirname, 'api');
    const safeApiName = parsedUrl.pathname.replace(/^\/api\//, '').replace(/\.js$/, '');
    if (!/^[a-zA-Z0-9-]+$/.test(safeApiName)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'API route not found' }));
      return;
    }

    const apiFilePath = path.join(apiDir, `${safeApiName}.js`);
    if (!apiFilePath.startsWith(apiDir + path.sep) || !fs.existsSync(apiFilePath)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'API route not found' }));
      return;
    }

    req.query = Object.fromEntries(parsedUrl.searchParams.entries());
    res.status = function (code) {
      if (!this.headersSent) {
        this.statusCode = code;
      }
      return this;
    };
    res.json = function (data) {
      if (!this.headersSent) {
        this.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      this.end(JSON.stringify(data));
      return this;
    };

    let bodySize = 0;
    let bodyData = '';
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return;
      bodySize += chunk.length;
      if (bodySize > MAX_BODY_BYTES) {
        tooLarge = true;
        res.status(413);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Connection', 'close');
        res.end(JSON.stringify({ error: 'Payload Too Large' }), () => {
          req.destroy();
        });
        req.pause();
        return;
      }
      bodyData += chunk;
    });

    req.on('end', async () => {
      if (tooLarge || res.writableEnded) return;
      if (bodyData) {
        try {
          req.body = JSON.parse(bodyData);
        } catch {
          res.status(400).json({ error: 'Invalid JSON request body' });
          return;
        }
      } else {
        req.body = {};
      }

      try {
        const fileUrl = pathToFileURL(apiFilePath).href;
        const mod = await import(fileUrl);
        const handler = mod.default || mod;
        if (typeof handler === 'function') {
          await handler(req, res);
        } else {
          res.status(500).json({ error: `Invalid API handler for ${safeApiName}` });
        }
      } catch (apiError) {
        console.error(`[API Error] ${safeApiName}:`, apiError);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Internal server error' });
        }
      }
    });
    return;
  }

  // Static / SPA asset serving
  let safePath = path.posix.normalize(parsedUrl.pathname);
  if (safePath.includes('..') || safePath.includes('\0')) {
    res.statusCode = 403;
    res.end('Access Denied');
    return;
  }

  // Always block legacy bypass portals, server scripts, dotfiles, configs, and raw JS internals
  const lowerPath = safePath.toLowerCase();
  const basename = path.posix.basename(lowerPath);
  const blockedPrefixes = ['/portals', '/scripts', '/functions', '/api', '/src', '/docs', '/problems', '/reasearch'];
  const blockedExtensions = /\.(env.*|bat|ps1|log|md|pptx|lock|rules|mjs)$/i;
  const blockedNames = new Set([
    'package.json',
    'package-lock.json',
    'firebase.json',
    'firestore.indexes.json',
    'database.rules.json',
    'vercel.json',
    'vite.config.mjs',
    'tsconfig.json',
    'server.js',
    'auth-guard.js',
    'firebase-config.js',
    'firebase-init.js',
    'tenant-config.js',
    'db-helper.js',
    'app.js',
    'main.js',
    'toast.js',
    'test-e2e.mjs'
  ]);

  if (
    basename.startsWith('.') ||
    lowerPath.includes('/.') ||
    blockedPrefixes.some((p) => lowerPath === p || lowerPath.startsWith(p + '/')) ||
    blockedExtensions.test(lowerPath) ||
    blockedNames.has(basename)
  ) {
    res.statusCode = 403;
    res.end('Access Denied');
    return;
  }

  const serveRoot = USE_DIST ? DIST_DIR : path.join(__dirname, 'public');
  const relativeTarget = safePath === '/' ? 'index.html' : safePath.replace(/^\/+/, '');
  const targetPath = path.resolve(serveRoot, relativeTarget);

  if (!targetPath.startsWith(serveRoot + path.sep) && targetPath !== path.join(serveRoot, 'index.html')) {
    res.statusCode = 403;
    res.end('Access Denied');
    return;
  }

  function sendFile(filePath, statusCode = 200, requestPath = safePath) {
    const ext = path.extname(filePath).toLowerCase();
    const isHashedAsset = requestPath.startsWith('/assets/') && ext !== '.html';
    const isHtml = ext === '.html' || path.basename(filePath).toLowerCase() === 'index.html';

    res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
    if (isHashedAsset) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (isHtml) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }

    res.statusCode = statusCode;
    fs.createReadStream(filePath).pipe(res);
  }

  fs.stat(targetPath, (err, stats) => {
    if (!err && stats.isFile()) {
      sendFile(targetPath, 200, safePath);
      return;
    }

    const distIndex = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(distIndex)) {
      sendFile(distIndex, 200, '/index.html');
    } else {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Frontend bundle not built. Run "npm run build" or "npm run dev".');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Cambus Connect server running on port ${PORT}`);
});
