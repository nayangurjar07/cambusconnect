// api/maps-config.js
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  verifyFirebaseToken,
  resolveHostTenantSlug
} from './_security.js';

function getServerMapsKey() {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

export default async function handler(req, res) {
  setSecurityHeaders(res);
  if (!(await enforceCors(req, res, ['GET', 'OPTIONS']))) {
    return;
  }

  const limitCheck = applyRateLimit(req, res, 120, 60 * 1000, 'maps-config');
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  // Fail closed if Firebase verification environment variables are unset
  const { projectId, firebaseApiKey } = getFirebaseServerEnv();
  if (!projectId || !firebaseApiKey) {
    return res.status(500).json({ error: 'Server misconfigured: Firebase verification environment unset' });
  }

  // Require valid Firebase Auth Bearer token on all non-OPTIONS requests (fail closed on GET & POST)
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Sign in required to load map layer' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const hostTenantHint = (await resolveHostTenantSlug(req)) || '';
  const tenantSlug = String(req.query?.tenant || hostTenantHint || '').trim();

  let authUser;
  try {
    authUser = await verifyFirebaseToken(idToken, firebaseApiKey, tenantSlug, {
      verifyRevocationOnline: false
    });
  } catch {
    return res.status(401).json({ error: 'Authentication failed' });
  }

  if (authUser.revoked || authUser.role === 'revoked') {
    return res.status(403).json({ error: 'Forbidden: Active institutional account required' });
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const key = getServerMapsKey();
  if (!key) {
    return res.status(200).json({
      success: false,
      apiKey: '',
      provider: 'google_maps',
      message: 'Google Maps API key is not configured in server environment'
    });
  }

  return res.status(200).json({
    success: true,
    apiKey: key,
    provider: 'google_maps',
    libraries: ['geometry'],
    status: 'active'
  });
}
