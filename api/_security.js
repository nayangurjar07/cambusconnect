// api/_security.js
// Shared security middleware & helpers for Vercel serverless API routes
import crypto from 'crypto';

const STATIC_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
  'https://cambusconnect.web.app',
  'https://cambusconnect.in',
  'https://www.cambusconnect.in'
]);

const CAMBUS_SUBDOMAIN_REGEX = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.cambusconnect\.in$/i;
const LOCALHOST_SUBDOMAIN_REGEX = /^http:\/\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.localhost:(3000|5173|4173)$/i;
const DOC_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;
const TRACKER_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const TENANT_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

const rateLimitBuckets = new Map();

export function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
}

export function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim();
  if (STATIC_ALLOWED_ORIGINS.has(normalized)) return true;
  if (CAMBUS_SUBDOMAIN_REGEX.test(normalized)) return true;
  if (LOCALHOST_SUBDOMAIN_REGEX.test(normalized)) return true;

  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (extraOrigins.includes(normalized)) return true;

  const configuredDomain = (process.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  if (configuredDomain && normalized === `https://${configuredDomain}`) return true;

  return false;
}

export function enforceCors(req, res, methods = ['GET', 'POST', 'OPTIONS']) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (origin) {
    if (isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    } else {
      res.status(403).json({ error: 'Forbidden: Origin not authorized' });
      return false;
    }
  }

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return false;
  }

  return true;
}

export function applyRateLimit(req, res, maxRequests = 120, windowMs = 60 * 1000) {
  const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-for'];
  const clientIp = Array.isArray(forwarded)
    ? forwarded[0]
    : String(forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();

  const bucketKey = `${clientIp}:${req.method}:${(req.url || '').split('?')[0]}`;
  const now = Date.now();

  if (rateLimitBuckets.size > 5000) {
    for (const [k, b] of rateLimitBuckets.entries()) {
      if (now >= b.resetAt) rateLimitBuckets.delete(k);
    }
  }

  let bucket = rateLimitBuckets.get(bucketKey);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
  }

  bucket.count += 1;
  rateLimitBuckets.set(bucketKey, bucket);

  res.setHeader('X-RateLimit-Limit', String(maxRequests));
  res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - bucket.count)));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

  if (bucket.count > maxRequests) {
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    return { allowed: false, retryAfter };
  }

  return { allowed: true };
}

export function getFirebaseServerEnv() {
  const projectId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const firebaseApiKey = (process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
  const databaseURL = (process.env.FIREBASE_DATABASE_URL || process.env.VITE_FIREBASE_DATABASE_URL || '').trim();
  const ownerProjectId = (process.env.OWNER_FIREBASE_PROJECT_ID || process.env.VITE_OWNER_FIREBASE_PROJECT_ID || '').trim();
  return { projectId, firebaseApiKey, databaseURL, ownerProjectId };
}

export function sanitizeDocId(raw) {
  const value = String(raw || '').trim();
  if (!DOC_ID_REGEX.test(value) || value.includes('..')) {
    return null;
  }
  return value;
}

export function sanitizeTrackerId(raw) {
  const value = String(raw || '').trim();
  if (!TRACKER_ID_REGEX.test(value) || value.includes('..')) {
    return null;
  }
  return value;
}

export function normalizeTenantSlug(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (!value || value === 'default') return 'default';
  if (!TENANT_SLUG_REGEX.test(value)) return null;
  return value;
}

export function parseFirestoreFields(fields) {
  if (!fields) return {};
  const obj = {};
  for (const key of Object.keys(fields)) {
    const val = fields[key];
    if (!val || typeof val !== 'object') continue;
    if ('stringValue' in val) obj[key] = val.stringValue;
    else if ('integerValue' in val) obj[key] = parseInt(val.integerValue, 10);
    else if ('doubleValue' in val) obj[key] = parseFloat(val.doubleValue);
    else if ('booleanValue' in val) obj[key] = val.booleanValue;
    else if ('nullValue' in val) obj[key] = null;
    else if ('arrayValue' in val) {
      obj[key] = (val.arrayValue.values || []).map((item) => {
        if ('stringValue' in item) return item.stringValue;
        if ('integerValue' in item) return parseInt(item.integerValue, 10);
        if ('doubleValue' in item) return parseFloat(item.doubleValue);
        if ('booleanValue' in item) return item.booleanValue;
        if ('mapValue' in item) return parseFirestoreFields(item.mapValue.fields);
        return '';
      });
    } else if ('mapValue' in val) {
      obj[key] = parseFirestoreFields(val.mapValue.fields);
    }
  }
  return obj;
}

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedGoogleCerts = { certs: null, expiresAt: 0 };

async function getGooglePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts.certs && now < cachedGoogleCerts.expiresAt) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Could not fetch Firebase public verification certificates');
  }
  const certs = await res.json();
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Math.min(3600 * 1000, Number(maxAgeMatch[1]) * 1000) : 10 * 60 * 1000;
  cachedGoogleCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

function decodeBase64Url(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export async function verifyFirebaseToken(idToken, apiKey = '', expectedTenantSlug = '') {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 8192) {
    throw new Error('Invalid token');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase JWT');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString('utf8'));
    payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8'));
  } catch {
    throw new Error('Malformed JWT segments');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const projectId = String(payload.aud || '').trim();
  if (!projectId || !/^[a-z0-9-]+$/i.test(projectId)) {
    throw new Error('Invalid token audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Invalid token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at invalid');
  }
  if (!payload.sub) {
    throw new Error('Token missing subject');
  }

  let certs = await getGooglePublicCerts(false);
  if (!certs[header.kid]) {
    certs = await getGooglePublicCerts(true);
  }
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown Firebase signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigValid = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!sigValid) {
    throw new Error('Invalid Firebase token signature');
  }

  // Ensure token belongs to default campus, Owner control-plane, or a registered tenant in ownerDb
  const { projectId: defaultPid, ownerProjectId } = getFirebaseServerEnv();
  const isKnownCore = projectId === defaultPid || (ownerProjectId && projectId === ownerProjectId);

  if (!isKnownCore) {
    if (!ownerProjectId) {
      throw new Error('Unauthorized Firebase project');
    }
    const cleanSlug = normalizeTenantSlug(expectedTenantSlug);
    let tenantAuthorized = false;
    if (cleanSlug && cleanSlug !== 'default') {
      const tRes = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(ownerProjectId)}/databases/(default)/documents/tenants/${encodeURIComponent(cleanSlug)}`
      );
      if (tRes.ok) {
        const tDoc = await tRes.json();
        const tFields = parseFirestoreFields(tDoc.fields);
        if (tFields?.firebaseConfig?.projectId === projectId && (tFields?.status || 'active') === 'active') {
          tenantAuthorized = true;
        }
      }
    }
    if (!tenantAuthorized) {
      throw new Error('Firebase project is not an authorized active tenant');
    }
  }

  // Optional revocation/account lookup check when matching the default project API key
  if (apiKey && projectId === defaultPid) {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    });
    if (!response.ok) {
      throw new Error('Token revoked or user disabled');
    }
  }

  return {
    localId: payload.user_id || payload.sub,
    email: payload.email || '',
    emailVerified: Boolean(payload.email_verified),
    projectId
  };
}

export async function getAuthorizedUserProfile(idToken, rawEmail, projectId) {
  const email = String(rawEmail || '').toLowerCase().trim();
  if (!email) return null;

  const encodedEmail = encodeURIComponent(email);
  const headers = { 'Authorization': `Bearer ${idToken}` };

  const userRes = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/users/${encodedEmail}`,
    { headers }
  );

  let userData = null;
  if (userRes.ok) {
    const userDoc = await userRes.json();
    userData = parseFirestoreFields(userDoc.fields);
  } else {
    const studentRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/students/${encodedEmail}`,
      { headers }
    );
    if (studentRes.ok) {
      const studentDoc = await studentRes.json();
      userData = { role: 'student', ...parseFirestoreFields(studentDoc.fields) };
    }
  }

  if (!userData) return null;

  const role = String(userData.role || 'student').toLowerCase().trim();
  const status = String(userData.status || 'Active').trim();
  if (role === 'revoked' || status === 'Terminated' || status === 'Suspended') {
    return null;
  }

  return {
    ...userData,
    email,
    role,
    status,
    tenantId: normalizeTenantSlug(userData.tenantId) || 'default'
  };
}

export function getPrimaryTenantSlug() {
  return normalizeTenantSlug(process.env.VITE_DEFAULT_TENANT_ID || process.env.DEFAULT_TENANT_ID) || 'iist';
}

export function isRootCollectionTenant(projectId, tenantId) {
  const { projectId: defaultPid } = getFirebaseServerEnv();
  if (projectId && defaultPid && projectId !== defaultPid) return true;
  const cleanTenant = normalizeTenantSlug(tenantId) || 'default';
  return cleanTenant === 'default' || cleanTenant === getPrimaryTenantSlug();
}

export function buildBusDocPath(projectId, tenantId, busId) {
  const safeProject = encodeURIComponent(projectId);
  const safeBusId = encodeURIComponent(busId);
  if (!isRootCollectionTenant(projectId, tenantId)) {
    const safeTenant = encodeURIComponent(tenantId);
    return `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/(default)/documents/tenants/${safeTenant}/buses/${safeBusId}`;
  }
  return `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/(default)/documents/buses/${safeBusId}`;
}
