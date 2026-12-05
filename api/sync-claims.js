// api/sync-claims.js
// Self-contained Vercel endpoint for Firebase Auth Custom Claims sync (zero external npm packages)
import crypto from 'crypto';
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  normalizeTenantSlug,
  getPrimaryTenantSlug,
  parseFirestoreFields,
  verifyFirebaseToken,
  isRootCollectionTenant,
  resolveHostTenantSlug
} from './_security.js';

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/identitytoolkit',
  'https://www.googleapis.com/auth/datastore'
].join(' ');

const ALLOWED_CLAIM_ROLES = new Set([
  'student',
  'driver',
  'conductor',
  'admin',
  'staff',
  'owner',
  'superadmin',
  'revoked'
]);

const serviceTokenCache = globalThis.__cambusServiceOAuthCache || new Map();
globalThis.__cambusServiceOAuthCache = serviceTokenCache;

export function resetServiceAccountTokenCache() {
  serviceTokenCache.clear();
}

function normalizePrivateKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\n/g, '\n');
}

function base64UrlEncodeJson(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}

async function getGoogleAccessToken(projectId, clientEmail, privateKeyPem) {
  const cacheKey = `${projectId}:${clientEmail}`;
  const now = Date.now();
  const cached = serviceTokenCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.accessToken;
  }

  const nowSec = Math.floor(now / 1000);
  const headerB64 = base64UrlEncodeJson({ alg: 'RS256', typ: 'JWT' });
  const payloadB64 = base64UrlEncodeJson({
    iss: clientEmail,
    sub: clientEmail,
    aud: OAUTH_TOKEN_URL,
    scope: OAUTH_SCOPES,
    iat: nowSec,
    exp: nowSec + 3600
  });

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${headerB64}.${payloadB64}`);
  signer.end();
  const signatureB64 = signer.sign(privateKeyPem).toString('base64url');
  const assertion = `${headerB64}.${payloadB64}.${signatureB64}`;

  const tokenRes = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`
  });

  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenJson?.access_token) {
    throw new Error(tokenJson?.error_description || tokenJson?.error || 'Failed to acquire Google OAuth2 access token');
  }

  const expiresInSec = Number(tokenJson.expires_in) || 3600;
  // Refresh 5 minutes prior to expiry (capped cleanly around ~50-55m)
  const effectiveTtlMs = Math.min(50 * 60 * 1000, Math.max(60 * 1000, (expiresInSec - 300) * 1000));
  serviceTokenCache.set(cacheKey, {
    accessToken: tokenJson.access_token,
    expiresAt: now + effectiveTtlMs
  });

  return tokenJson.access_token;
}

async function fetchFirestoreDoc(url, accessToken) {
  const res = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`Firestore lookup failed (${res.status})`);
  }
  const docJson = await res.json();
  if (!docJson?.fields) return null;
  return {
    id: docJson.name ? docJson.name.split('/').pop() : '',
    ...parseFirestoreFields(docJson.fields)
  };
}

async function resolveAssignedBusIdFromBuses({ projectId, tenantId, record, email, role, accessToken }) {
  if (record?.assignedBusId && String(record.assignedBusId).trim()) {
    return String(record.assignedBusId).trim();
  }

  const busNum = String(
    record?.assignedBus || record?.assignedBusNumber || record?.busNumber || ''
  )
    .trim()
    .toLowerCase();
  const needsCrewLookup = role === 'driver' || role === 'conductor';
  if (!busNum && !needsCrewLookup) return null;

  const baseFs = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const candidateColUrls = [];
  if (!isRootCollectionTenant(projectId, tenantId) && tenantId && tenantId !== 'default') {
    candidateColUrls.push(`${baseFs}/tenants/${encodeURIComponent(tenantId)}/buses?pageSize=200`);
  }
  candidateColUrls.push(`${baseFs}/buses?pageSize=200`);

  for (const colUrl of candidateColUrls) {
    try {
      const res = await fetch(colUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!res.ok) continue;
      const json = await res.json();
      const docs = Array.isArray(json?.documents) ? json.documents : [];
      for (const d of docs) {
        const busId = d.name ? d.name.split('/').pop() : '';
        if (!busId) continue;
        const fields = parseFirestoreFields(d.fields);

        if (busNum && String(fields.number || '').trim().toLowerCase() === busNum) {
          return busId;
        }

        if (needsCrewLookup && email) {
          const crewEmails = [
            fields.driverEmail,
            fields.conductorEmail,
            fields.primaryDriver?.email,
            fields.secondaryDriver?.email,
            fields.primaryConductor?.email,
            fields.secondaryConductor?.email,
            ...(Array.isArray(fields.driverEmails) ? fields.driverEmails : []),
            ...(Array.isArray(fields.conductorEmails) ? fields.conductorEmails : [])
          ]
            .filter(Boolean)
            .map((item) => String(item).toLowerCase().trim());

          if (crewEmails.includes(email)) {
            return busId;
          }
        }
      }
    } catch {
      // continue checking next collection
    }
  }

  return null;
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

  const limitCheck = applyRateLimit(req, res, 30, 60 * 1000, 'sync-claims');
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many claim sync requests. Please try again shortly.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  const { projectId, firebaseApiKey } = getFirebaseServerEnv();
  const clientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKeyPem = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  // Verify caller Bearer JWT before trusting any identity
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization token header' });
  }

  let verifiedUser;
  try {
    const idToken = authHeader.slice(7).trim();
    verifiedUser = await verifyFirebaseToken(idToken, firebaseApiKey, '', {
      verifyRevocationOnline: false
    });
  } catch {
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired authentication token' });
  }

  // Fail closed if service account credentials are not configured
  if (!projectId || !clientEmail || !privateKeyPem) {
    return res.status(500).json({
      error: 'Server configuration incomplete: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY are required.'
    });
  }

  if (verifiedUser.projectId !== projectId) {
    return res.status(403).json({
      error: 'Forbidden: Token project does not match configured backend service project.'
    });
  }

  const uid = String(verifiedUser.localId || '').trim();
  const email = String(verifiedUser.email || '').toLowerCase().trim();
  if (!uid || !email) {
    return res.status(401).json({ error: 'Unauthorized: Authenticated token must include uid and email.' });
  }

  try {
    const accessToken = await getGoogleAccessToken(projectId, clientEmail, privateKeyPem);
    const encodedEmail = encodeURIComponent(email);
    const baseFs = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;

    // Fetch authoritative profile from Firestore (`users/{email}`, `students/{email}`, optional tenant `students/{email}`)
    const [userData, rootStudentData] = await Promise.all([
      fetchFirestoreDoc(`${baseFs}/users/${encodedEmail}`, accessToken),
      fetchFirestoreDoc(`${baseFs}/students/${encodedEmail}`, accessToken)
    ]);

    const hostTenantSlug = await resolveHostTenantSlug(req).catch(() => null);
    const candidateTenantSlug =
      normalizeTenantSlug(userData?.tenantId) ||
      normalizeTenantSlug(rootStudentData?.tenantId) ||
      hostTenantSlug ||
      'default';

    let tenantStudentData = null;
    if (candidateTenantSlug && candidateTenantSlug !== 'default') {
      tenantStudentData = await fetchFirestoreDoc(
        `${baseFs}/tenants/${encodeURIComponent(candidateTenantSlug)}/students/${encodedEmail}`,
        accessToken
      );
    }

    const studentData = rootStudentData || tenantStudentData;
    if (!userData && !studentData) {
      return res.status(403).json({
        error: 'Forbidden: No registered campus user or student profile exists for this account.'
      });
    }

    // Match scripts/backfill-claims.js exact precedence (users doc overrides student doc)
    const mergedRecord = {
      ...(studentData || {}),
      ...(userData || {})
    };

    const rawRole = String(mergedRecord.role || (studentData ? 'student' : ''))
      .toLowerCase()
      .trim();
    const role = ALLOWED_CLAIM_ROLES.has(rawRole) ? rawRole : 'student';
    const status = String(mergedRecord.status || 'Active').trim();
    const revoked =
      mergedRecord.revoked === true ||
      role === 'revoked' ||
      status === 'Terminated' ||
      status === 'Suspended';

    const primarySlug = getPrimaryTenantSlug();
    const docTenant = normalizeTenantSlug(mergedRecord.tenantId);
    const resolvedTenantId =
      docTenant && docTenant !== 'default'
        ? docTenant
        : (tenantStudentData ? candidateTenantSlug : primarySlug);

    const assignedBusId = await resolveAssignedBusIdFromBuses({
      projectId,
      tenantId: resolvedTenantId,
      record: mergedRecord,
      email,
      role,
      accessToken
    });

    const claims = {
      role,
      tenantId: resolvedTenantId,
      assignedBusId: assignedBusId || null,
      revoked
    };

    const updateRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/accounts:update`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          localId: uid,
          customAttributes: JSON.stringify(claims)
        })
      }
    );

    if (!updateRes.ok) {
      const errBody = await updateRes.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Identity Toolkit accounts:update failed (${updateRes.status})`);
    }

    return res.status(200).json({ synced: true, claims });
  } catch (err) {
    console.error('[api/sync-claims] Failed to sync custom claims:', err?.message || err);
    return res.status(500).json({ error: 'Failed to synchronize Firebase Auth Custom Claims.' });
  }
}
