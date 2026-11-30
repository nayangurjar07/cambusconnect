// api/maps-config.js
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  verifyFirebaseToken,
  getAuthorizedUserProfile
} from './_security.js';

let runtimeKeyOverride = null;

function getServerMapsKey() {
  return (
    runtimeKeyOverride ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

export default async function handler(req, res) {
  setSecurityHeaders(res);
  if (!enforceCors(req, res, ['GET', 'POST', 'OPTIONS'])) {
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const limitCheck = applyRateLimit(req, res, 120, 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  // GET: Serve Google Maps client key (browser-referrer restricted key)
  if (req.method === 'GET') {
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
      status: 'active',
      source: runtimeKeyOverride ? 'runtime_override' : 'server_env'
    });
  }

  // POST: Update runtime Google Maps key (Platform Owner Only — Fail Closed)
  const { projectId, firebaseApiKey } = getFirebaseServerEnv();
  if (!firebaseApiKey || !projectId) {
    return res.status(500).json({ error: 'Server authentication environment is not configured' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token in Authorization header' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();

  let authUser;
  try {
    authUser = await verifyFirebaseToken(idToken, firebaseApiKey);
  } catch {
    return res.status(401).json({ error: 'Authentication failed' });
  }

  const userProfile = await getAuthorizedUserProfile(idToken, authUser.email, projectId);
  if (!userProfile || !['owner', 'superadmin'].includes(userProfile.role)) {
    return res.status(403).json({ error: 'Forbidden: Only platform owners can modify Maps configuration' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ success: false, error: 'Invalid JSON payload' });
  }

  const newKey = body.apiKey;
  if (typeof newKey === 'string' && newKey.trim().length > 0) {
    const sanitizedKey = newKey.trim();
    if (!/^AIza[0-9A-Za-z_-]{35}$/.test(sanitizedKey)) {
      return res.status(400).json({ success: false, error: 'Invalid Google Maps API key format' });
    }
    runtimeKeyOverride = sanitizedKey;
    return res.status(200).json({
      success: true,
      message: 'Google Maps API key updated in runtime server memory',
      source: 'runtime_override'
    });
  }

  if (newKey === '') {
    runtimeKeyOverride = null;
    return res.status(200).json({
      success: true,
      message: 'Google Maps API key reset to server environment default',
      source: 'server_env'
    });
  }

  return res.status(400).json({ success: false, error: 'Invalid apiKey parameter' });
}
