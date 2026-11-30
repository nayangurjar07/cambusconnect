// api/save-settings.js
import crypto from 'crypto';
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  verifyFirebaseToken,
  getAuthorizedUserProfile
} from './_security.js';

function encrypt(text, key) {
  const iv = crypto.randomBytes(16);
  const hashedKey = crypto.createHash('sha256').update(key).digest();
  const cipher = crypto.createCipheriv('aes-256-cbc', hashedKey, iv);
  let encrypted = cipher.update(text);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  return iv.toString('hex') + ':' + encrypted.toString('hex');
}

export default async function handler(req, res) {
  setSecurityHeaders(res);
  if (!enforceCors(req, res, ['POST', 'OPTIONS'])) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const limitCheck = applyRateLimit(req, res, 30, 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : '';
  if (!apiKey || !clientSecret) {
    return res.status(400).json({ error: 'Missing parameters: apiKey or clientSecret' });
  }

  const { projectId, firebaseApiKey } = getFirebaseServerEnv();
  if (!projectId || !firebaseApiKey) {
    return res.status(500).json({ error: 'Server configuration missing Firebase keys' });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization token header' });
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
    return res.status(403).json({ error: 'Access denied: Platform owner privileges required' });
  }

  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length < 16) {
    return res.status(500).json({ error: 'Server configuration missing valid ENCRYPTION_KEY environment variable' });
  }

  try {
    const apiKeyEncrypted = encrypt(apiKey, encryptionKey);
    const clientSecretEncrypted = encrypt(clientSecret, encryptionKey);

    const patchUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/settings/tracking`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        fields: {
          provider: { stringValue: 'mapmyindia' },
          apiKeyEncrypted: { stringValue: apiKeyEncrypted },
          clientSecretEncrypted: { stringValue: clientSecretEncrypted }
        }
      })
    });

    if (!patchRes.ok) {
      return res.status(502).json({ error: 'Failed to persist encrypted telemetry configuration' });
    }

    return res.status(200).json({
      success: true,
      message: 'GPS credentials encrypted and saved successfully.'
    });
  } catch {
    return res.status(500).json({ error: 'Failed to process telematics configuration' });
  }
}
