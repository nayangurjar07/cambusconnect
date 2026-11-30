// src/utils/crypto.js

export const TIME_STEP_MS = 15 * 1000; // 15-second rotating TOTP window

let serverClockOffsetMs = 0;

/**
 * Returns UTC epoch milliseconds adjusted by any synced server clock offset.
 */
export function getSyncedNow() {
  return Date.now() + serverClockOffsetMs;
}

/**
 * Synchronizes local clock offset against backend HTTP Date / X-Server-Date-Ms.
 * Ignores stale RTT samples (>3s) and sub-1.2s HTTP-Date truncation jitter so an
 * already-accurate device clock stays aligned with browser UTC timing.
 */
export async function syncServerClockOffset() {
  try {
    const t0 = Date.now();
    const res = await fetch('/api/maps-config', { method: 'GET', cache: 'no-store' });
    const t1 = Date.now();
    const rtt = t1 - t0;
    if (!res || rtt > 3000) return serverClockOffsetMs;

    const serverMsHeader = res.headers?.get?.('x-server-date-ms');
    const dateHeader = res.headers?.get?.('date');
    let serverMs = serverMsHeader ? Number(serverMsHeader) : NaN;
    if (!Number.isFinite(serverMs) && dateHeader) {
      serverMs = Date.parse(dateHeader);
    }
    if (!Number.isFinite(serverMs) || serverMs <= 0) {
      return serverClockOffsetMs;
    }

    const estimatedServerMs = serverMs + 500;
    const midpoint = t0 + rtt / 2;
    const delta = estimatedServerMs - midpoint;
    serverClockOffsetMs = Math.abs(delta) > 1200 ? Math.round(delta) : 0;
  } catch {
    // Keep existing offset (default 0) when offline
  }
  return serverClockOffsetMs;
}

/**
 * Generates a random cryptographic secret for a new student.
 * Uses Web Crypto API for secure randomness.
 */
export function generateQrSecret() {
  const array = new Uint8Array(16);
  window.crypto.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Hashes a secret and a time window index using SHA-256.
 */
async function generateHash(secret, timeIndex) {
  const encoder = new TextEncoder();
  const data = encoder.encode(`${secret}:${timeIndex}`);
  const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').substring(0, 16);
}

/**
 * Generates the current TOTP payload for a student.
 * Rotates every 15 seconds and includes persistent deviceSessionId for single-device binding.
 */
export async function generateTotpPayload(email, secret, deviceSessionId = null, explicitTimeIndex = null, tenantId = null) {
  const timeIndex =
    explicitTimeIndex !== null && explicitTimeIndex !== undefined
      ? explicitTimeIndex
      : Math.floor(getSyncedNow() / TIME_STEP_MS);
  const hash = await generateHash(secret, timeIndex);

  const payload = {
    email,
    totp: hash,
    t: timeIndex
  };

  if (deviceSessionId) {
    payload.d = String(deviceSessionId).slice(0, 12);
  }
  if (tenantId) {
    payload.tenantId = String(tenantId).toLowerCase();
  }

  return JSON.stringify(payload);
}

/**
 * Verifies a scanned TOTP payload against the student's secret in the database.
 * Accepts a ±1 time step window (30-second window) to accommodate device clock drift.
 */
export async function verifyTotp(scannedTotp, secret) {
  if (!scannedTotp || !secret || typeof secret !== 'string' || secret.trim().length === 0) {
    return false;
  }

  const currentTimeIndex = Math.floor(getSyncedNow() / TIME_STEP_MS);

  // Check current and adjacent steps (±1 step grace period for clock skew)
  for (let offset = -1; offset <= 1; offset++) {
    const expectedHash = await generateHash(secret, currentTimeIndex + offset);
    if (scannedTotp === expectedHash) {
      return true;
    }
  }

  return false;
}
