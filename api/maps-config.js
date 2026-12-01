// api/maps-config.js
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  verifyFirebaseToken,
  getAuthorizedUserProfile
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
  if (!enforceCors(req, res, ['GET', 'OPTIONS'])) {
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const limitCheck = applyRateLimit(req, res, 120, 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  // Require valid Firebase Auth Bearer token — Maps key is never served to unauthenticated callers
  const { firebaseApiKey } = getFirebaseServerEnv();
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Sign in required to load map layer' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const tenantSlug = String(req.query?.tenant || '').trim();

  let authUser;
  try {
    authUser = await verifyFirebaseToken(idToken, firebaseApiKey, tenantSlug);
  } catch {
    return res.status(401).json({ error: 'Authentication failed' });
  }

  const profile = await getAuthorizedUserProfile(idToken, authUser.email, authUser.projectId);
  if (!profile) {
    return res.status(403).json({ error: 'Forbidden: Active institutional account required' });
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
