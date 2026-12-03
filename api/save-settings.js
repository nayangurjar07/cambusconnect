// api/save-settings.js
import crypto from 'crypto';
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  normalizeTenantSlug,
  isRootCollectionTenant,
  verifyFirebaseToken,
  getAuthorizedUserProfile
} from './_security.js';

const ALLOWED_PROVIDERS = new Set(['traccar', 'mapmyindia', 'custom_api']);

function isSafeHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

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
  if (!(await enforceCors(req, res, ['POST', 'OPTIONS']))) {
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST', 'OPTIONS']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const limitCheck = applyRateLimit(req, res, 30, 60 * 1000, 'save-settings');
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

  const provider = ALLOWED_PROVIDERS.has(String(body.provider || '').trim())
    ? String(body.provider).trim()
    : 'mapmyindia';
  const endpointUrl = typeof body.endpointUrl === 'string' ? body.endpointUrl.trim() : '';
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : apiKey;
  const tenantSlug = normalizeTenantSlug(body.tenantId) || 'default';

  if (!apiKey) {
    return res.status(400).json({ error: 'Missing required parameter: apiKey' });
  }
  if ((provider === 'traccar' || provider === 'custom_api') && !isSafeHttpsUrl(endpointUrl)) {
    return res.status(400).json({ error: 'A valid public HTTPS endpoint URL is required for this GPS provider' });
  }

  const { projectId: defaultProjectId, firebaseApiKey } = getFirebaseServerEnv();

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization token header' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();

  let authUser;
  try {
    authUser = await verifyFirebaseToken(idToken, firebaseApiKey, tenantSlug, {
      verifyRevocationOnline: true
    });
  } catch {
    return res.status(401).json({ error: 'Authentication failed' });
  }

  const targetProjectId = authUser.projectId || defaultProjectId;
  if (!targetProjectId) {
    return res.status(500).json({ error: 'Unable to determine target Firebase project' });
  }

  const userProfile = await getAuthorizedUserProfile(idToken, authUser.email, targetProjectId);
  if (!userProfile || !['admin', 'owner', 'superadmin'].includes(userProfile.role)) {
    return res.status(403).json({ error: 'Access denied: Campus Admin privileges required' });
  }

  const encryptionKey = process.env.ENCRYPTION_KEY;
  if (!encryptionKey || encryptionKey.length < 16) {
    return res.status(500).json({ error: 'Server configuration missing valid ENCRYPTION_KEY environment variable' });
  }

  try {
    const apiKeyEncrypted = encrypt(apiKey, encryptionKey);
    const clientSecretEncrypted = encrypt(clientSecret, encryptionKey);

    const docPath = isRootCollectionTenant(targetProjectId, tenantSlug)
      ? 'settings/tracking'
      : `tenants/${encodeURIComponent(tenantSlug)}/settings/tracking`;

    const patchUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(targetProjectId)}/databases/(default)/documents/${docPath}`;
    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        fields: {
          provider: { stringValue: provider },
          endpointUrl: { stringValue: endpointUrl },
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
