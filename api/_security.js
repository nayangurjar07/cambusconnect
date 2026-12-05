// api/_security.js
// Shared security middleware & helpers for Vercel serverless API routes
import crypto from 'crypto';

const PROD_ALLOWED_ORIGINS = new Set([
  'https://cambusconnect.in',
  'https://www.cambusconnect.in',
  'https://cambusconnect.web.app'
]);

const DEV_LOCALHOST_REGEX = /^http:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.)?(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const DEV_LAN_ORIGIN_REGEX = /^http:\/\/(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(?::\d{1,5})?$/;
const CAMBUS_SUBDOMAIN_REGEX = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?\.cambusconnect\.in$/i;
const DOC_ID_REGEX = /^[A-Za-z0-9._-]{1,64}$/;
const TRACKER_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const TENANT_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const RESERVED_SUBDOMAINS = new Set([
  'www', 'app', 'portal', 'api', 'admin', 'owner', 'login', 'static', 'cdn', 'mail', 'assets'
]);

const DYNAMIC_DOMAINS_TTL_MS = 5 * 60 * 1000; // 5 minutes memory cache
const scopedRateLimitBuckets = globalThis.__cambusScopedRateLimits || new Map();
globalThis.__cambusScopedRateLimits = scopedRateLimitBuckets;

const dynamicDomainsCache = globalThis.__cambusDynamicDomainsCache || {
  origins: new Set(),
  slugByHost: new Map(),
  expiresAt: 0
};
globalThis.__cambusDynamicDomainsCache = dynamicDomainsCache;

export function resetDynamicDomainsCache() {
  dynamicDomainsCache.origins = new Set();
  dynamicDomainsCache.slugByHost = new Map();
  dynamicDomainsCache.expiresAt = 0;
}

function cleanupExpiredRateLimits(now = Date.now()) {
  for (const [scope, bucketMap] of scopedRateLimitBuckets.entries()) {
    for (const [k, b] of bucketMap.entries()) {
      if (now >= b.resetAt) bucketMap.delete(k);
    }
    if (bucketMap.size === 0 && scope !== 'default') {
      scopedRateLimitBuckets.delete(scope);
    }
  }
}

if (!globalThis.__cambusRateLimitCleanupTimer) {
  const timer = setInterval(() => cleanupExpiredRateLimits(), 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  globalThis.__cambusRateLimitCleanupTimer = timer;
}

export function isProductionRuntime() {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
}

function extractHostAndOrigin(raw) {
  const val = String(raw || '').trim().toLowerCase().replace(/\/+$/, '');
  if (!val) return null;
  try {
    const withScheme = val.startsWith('http://') || val.startsWith('https://') ? val : `https://${val}`;
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return null;
    const portSuffix = parsed.port ? `:${parsed.port}` : '';
    return {
      host: `${parsed.hostname}${portSuffix}`.toLowerCase(),
      hostname: parsed.hostname.toLowerCase(),
      origin: `${parsed.protocol}//${parsed.hostname}${portSuffix}`.toLowerCase()
    };
  } catch {
    return null;
  }
}

function collectDomainsFromTenantRecord(tenantId, tenantData, origins, slugByHost) {
  if (!tenantData || typeof tenantData !== 'object') return;
  const status = String(tenantData.status || 'active').toLowerCase().trim();
  if (status !== 'active') return;

  const slug = normalizeTenantSlug(tenantData.slug || tenantData.id || tenantId);
  const candidates = [];

  if (tenantData.customDomain) candidates.push(tenantData.customDomain);
  for (const fieldName of ['customDomains', 'domains', 'allowedOrigins']) {
    const rawVal = tenantData[fieldName];
    if (Array.isArray(rawVal)) {
      candidates.push(...rawVal);
    } else if (typeof rawVal === 'string') {
      candidates.push(...rawVal.split(','));
    }
  }

  for (const item of candidates) {
    const parsed = extractHostAndOrigin(item);
    if (!parsed) continue;
    if (parsed.hostname.endsWith('.vercel.app')) continue;
    origins.add(parsed.origin);
    origins.add(`https://${parsed.hostname}`);
    if (!isProductionRuntime() && parsed.hostname === 'localhost') {
      origins.add(`http://${parsed.host}`);
    }
    if (slug && slug !== 'default') {
      slugByHost.set(parsed.hostname, slug);
      slugByHost.set(parsed.host, slug);
    }
  }
}

export async function getDynamicTenantDomainsRegistry(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && dynamicDomainsCache.expiresAt > now) {
    return dynamicDomainsCache;
  }

  const nextOrigins = new Set();
  const nextSlugByHost = new Map();
  const { projectId, ownerProjectId, databaseURL, ownerDatabaseURL } = getFirebaseServerEnv();
  const registryProjects = [ownerProjectId, projectId].filter((pid, idx, arr) => pid && arr.indexOf(pid) === idx);

  for (const pid of registryProjects) {
    try {
      const res = await fetch(
        `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(pid)}/databases/(default)/documents/tenants?pageSize=200`
      );
      if (res.ok) {
        const json = await res.json();
        const docs = Array.isArray(json.documents) ? json.documents : [];
        for (const d of docs) {
          const docId = d.name ? d.name.split('/').pop() : '';
          const fields = parseFirestoreFields(d.fields);
          collectDomainsFromTenantRecord(docId, fields, nextOrigins, nextSlugByHost);
        }
      }
    } catch {
      // ignore network fallback; try next source
    }
  }

  const rtdbBases = [ownerDatabaseURL, databaseURL].filter((u, idx, arr) => u && arr.indexOf(u) === idx);
  for (const dbBase of rtdbBases) {
    try {
      const rtdbRes = await fetch(`${dbBase.replace(/\/$/, '')}/tenants.json`);
      if (rtdbRes.ok) {
        const map = await rtdbRes.json();
        if (map && typeof map === 'object') {
          for (const [tid, tVal] of Object.entries(map)) {
            if (!tVal || typeof tVal !== 'object') continue;
            const metaNode = tVal.meta && typeof tVal.meta === 'object' ? { ...tVal, ...tVal.meta } : tVal;
            collectDomainsFromTenantRecord(tid, metaNode, nextOrigins, nextSlugByHost);
          }
        }
      }
    } catch {
      // ignore RTDB fallback error
    }
  }

  dynamicDomainsCache.origins = nextOrigins;
  dynamicDomainsCache.slugByHost = nextSlugByHost;
  dynamicDomainsCache.expiresAt = now + DYNAMIC_DOMAINS_TTL_MS;
  return dynamicDomainsCache;
}

export function isAllowedOriginSync(origin) {
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim().replace(/\/+$/, '');

  if (PROD_ALLOWED_ORIGINS.has(normalized)) return true;
  if (CAMBUS_SUBDOMAIN_REGEX.test(normalized)) return true;

  if (!isProductionRuntime() && (DEV_LOCALHOST_REGEX.test(normalized) || DEV_LAN_ORIGIN_REGEX.test(normalized))) {
    return true;
  }

  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (extraOrigins.includes(normalized)) return true;

  const configuredDomain = (process.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim();
  if (configuredDomain && normalized === `https://${configuredDomain}`) return true;

  return false;
}

export async function isAllowedOrigin(origin) {
  if (isAllowedOriginSync(origin)) return true;
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim().toLowerCase().replace(/\/+$/, '');
  const registry = await getDynamicTenantDomainsRegistry(false);
  return registry.origins.has(normalized);
}

export async function enforceCors(req, res, methods = ['GET', 'POST', 'OPTIONS']) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (origin) {
    const allowed = await isAllowedOrigin(origin);
    if (allowed) {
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

export function applyRateLimit(req, res, maxRequests = 120, windowMs = 60 * 1000, scope = 'default') {
  const forwarded = req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.headers['x-forwarded-for'];
  const ip = Array.isArray(forwarded)
    ? forwarded[0]
    : String(forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const host = String(req.headers.host || 'unknown').toLowerCase().trim();

  const rateLimitBuckets = scopedRateLimitBuckets.get(scope) || new Map();
  scopedRateLimitBuckets.set(scope, rateLimitBuckets);

  // Key strictly by ip:host so callers cannot bypass limits by rotating query params like busId
  const bucketKey = `${ip}:${host}`;
  const now = Date.now();

  if (rateLimitBuckets.size > 5000) {
    cleanupExpiredRateLimits(now);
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
  const ownerDatabaseURL = (process.env.OWNER_FIREBASE_DATABASE_URL || process.env.VITE_OWNER_FIREBASE_DATABASE_URL || '').trim();
  return { projectId, firebaseApiKey, databaseURL, ownerProjectId, ownerDatabaseURL };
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

export function getPrimaryTenantSlug() {
  const configured = String(process.env.DEFAULT_TENANT_ID || process.env.VITE_DEFAULT_TENANT_ID || '').trim();
  return (configured ? normalizeTenantSlug(configured) : null) || 'default';
}

export function extractSubdomainSlugFromHost(rawHost = '') {
  const parsed = extractHostAndOrigin(rawHost);
  if (!parsed) return null;
  const hostname = parsed.hostname;

  if (hostname.endsWith('.localhost')) {
    const sub = hostname.slice(0, -'.localhost'.length).split('.').pop();
    const clean = normalizeTenantSlug(sub);
    if (clean && clean !== 'default' && !RESERVED_SUBDOMAINS.has(clean)) return clean;
  }

  const rootDomains = (process.env.ROOT_DOMAINS || process.env.VITE_ROOT_DOMAINS || 'cambusconnect.in')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  for (const rootDomain of rootDomains) {
    if (hostname.endsWith(`.${rootDomain}`)) {
      const sub = hostname.slice(0, -(rootDomain.length + 1));
      if (sub && !sub.includes('.')) {
        const clean = normalizeTenantSlug(sub);
        if (clean && clean !== 'default' && !RESERVED_SUBDOMAINS.has(clean)) return clean;
      }
    }
  }

  return null;
}

export async function resolveHostTenantSlug(req) {
  const rawHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim();
  const origin = String(req?.headers?.origin || '').trim();

  for (const candidate of [origin, rawHost]) {
    if (!candidate) continue;
    const subSlug = extractSubdomainSlugFromHost(candidate);
    if (subSlug) return subSlug;

    const parsed = extractHostAndOrigin(candidate);
    if (parsed) {
      const registry = await getDynamicTenantDomainsRegistry(false);
      const customSlug = registry.slugByHost.get(parsed.hostname) || registry.slugByHost.get(parsed.host);
      if (customSlug) return customSlug;
    }
  }
  return null;
}

/**
 * Resolves active tenant in strict SaaS precedence:
 * 1. Request hostname/subdomain or matching custom domain in `tenants` registry
 * 2. Authenticated user's `tenantId` Custom Claim
 * 3. `process.env.DEFAULT_TENANT_ID` / `process.env.VITE_DEFAULT_TENANT_ID` (fallback `'default'`)
 */
export async function resolveRequestTenant(req, authUser = null, explicitOwnerOverride = null) {
  const role = String(authUser?.role || '').toLowerCase().trim();
  const isOwner = role === 'owner' || role === 'superadmin';

  if (isOwner && explicitOwnerOverride && explicitOwnerOverride !== 'default') {
    return explicitOwnerOverride;
  }

  const hostTenant = await resolveHostTenantSlug(req);
  if (hostTenant) {
    return hostTenant;
  }

  if (authUser?.tenantId && authUser.tenantId !== 'default') {
    return authUser.tenantId;
  }

  if (authUser?.tenantId === 'default') {
    const envPrimary = getPrimaryTenantSlug();
    return envPrimary || 'default';
  }

  return getPrimaryTenantSlug();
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

export async function verifyFirebaseToken(idToken, apiKey = '', expectedTenantSlug = '', options = {}) {
  const { verifyRevocationOnline = false } = options || {};
  if (!idToken || typeof idToken !== 'string' || idToken.length > 8192) {
    throw new Error('Invalid token');
  }

  const { projectId: defaultPid, ownerProjectId } = getFirebaseServerEnv();
  if (!defaultPid && !ownerProjectId) {
    throw new Error('Firebase server project configuration missing');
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

  // Ensure token belongs to default campus, Owner control-plane, or a registered active tenant
  const isKnownCore = projectId === defaultPid || (ownerProjectId && projectId === ownerProjectId);
  if (!isKnownCore) {
    if (!ownerProjectId) {
      throw new Error('Unauthorized Firebase project');
    }
    const cleanSlug = normalizeTenantSlug(expectedTenantSlug || payload.tenantId);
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

  // Online revocation check reserved strictly for sensitive admin mutation endpoints (e.g., save-settings)
  if (verifyRevocationOnline && apiKey && projectId === defaultPid) {
    const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken })
    });
    if (!response.ok) {
      throw new Error('Token revoked or user disabled');
    }
  }

  const claimRole = typeof payload.role === 'string' ? payload.role.toLowerCase().trim() : null;
  const claimTenantId = typeof payload.tenantId === 'string' ? (normalizeTenantSlug(payload.tenantId) || null) : null;
  const claimAssignedBusId = payload.assignedBusId ? String(payload.assignedBusId).trim() : null;
  const claimRevoked = payload.revoked === true || claimRole === 'revoked';

  return {
    localId: payload.user_id || payload.sub,
    email: String(payload.email || '').toLowerCase().trim(),
    emailVerified: Boolean(payload.email_verified),
    projectId,
    role: claimRole,
    tenantId: claimTenantId,
    assignedBusId: claimAssignedBusId,
    revoked: claimRevoked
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

export function isRootCollectionTenant(projectId, tenantId) {
  const { projectId: defaultPid } = getFirebaseServerEnv();
  if (projectId && defaultPid && projectId !== defaultPid) return true;
  const cleanTenant = normalizeTenantSlug(tenantId) || 'default';
  return cleanTenant === 'default' || cleanTenant === getPrimaryTenantSlug();
}

export function buildBusDocPath(projectId, tenantId, busId = '') {
  const safeProject = encodeURIComponent(projectId);
  const safeBusId = busId ? `/${encodeURIComponent(busId)}` : '';
  if (!isRootCollectionTenant(projectId, tenantId)) {
    const safeTenant = encodeURIComponent(tenantId);
    return `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/(default)/documents/tenants/${safeTenant}/buses${safeBusId}`;
  }
  return `https://firestore.googleapis.com/v1/projects/${safeProject}/databases/(default)/documents/buses${safeBusId}`;
}

export function buildRtdbLocationPath(projectId, tenantId, busId = '') {
  const safeBusId = busId ? `/${encodeURIComponent(busId)}` : '';
  if (!isRootCollectionTenant(projectId, tenantId)) {
    const safeTenant = encodeURIComponent(tenantId);
    return `tenants/${safeTenant}/live_locations${safeBusId}`;
  }
  return `live_locations${safeBusId}`;
}
