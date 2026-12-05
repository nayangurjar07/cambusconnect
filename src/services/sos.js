// src/services/sos.js
import {
  auth,
  rtdb,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  getActiveTenantKey,
  sanitizeTenantSlug,
  tenantCollection,
  tenantDoc,
  rtdbRef,
  rtdbOnValue,
  rtdbGet,
  rtdbSet,
  rtdbUpdate,
  rtdbServerTimestamp
} from '../config/firebase';
import { getBus, getRtdbLocationPath } from './transit';

export const SOS_COOLDOWN_MS = 60 * 1000;
const GEOLOCATION_TIMEOUT_MS = 3500;

function isValidCoordPair(lat, lng) {
  const numLat = typeof lat === 'number' ? lat : parseFloat(lat);
  const numLng = typeof lng === 'number' ? lng : parseFloat(lng);
  return (
    Number.isFinite(numLat) &&
    Number.isFinite(numLng) &&
    !(numLat === 0 && numLng === 0) &&
    numLat >= -90 &&
    numLat <= 90 &&
    numLng >= -180 &&
    numLng <= 180
  );
}

function getStorageSafe() {
  return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
}

function buildUserScopedKey(prefix, identity) {
  const cleanId = String(identity || 'anon').toLowerCase().trim().replace(/[^a-z0-9_@.-]/g, '_');
  return `${prefix}_${cleanId}`;
}

export function getRemainingSosCooldownMs(identity) {
  const storage = getStorageSafe();
  if (!storage || !identity) return 0;
  try {
    const raw = storage.getItem(buildUserScopedKey('cambus_sos_cd', identity));
    const until = Number(raw);
    if (!Number.isFinite(until) || until <= Date.now()) return 0;
    return until - Date.now();
  } catch {
    return 0;
  }
}

export function setLocalSosCooldown(identity, durationMs = SOS_COOLDOWN_MS) {
  const storage = getStorageSafe();
  if (!storage || !identity) return;
  try {
    storage.setItem(buildUserScopedKey('cambus_sos_cd', identity), String(Date.now() + durationMs));
  } catch {
    // ignore quota errors
  }
}

export function getStoredOwnSosAlert(identity) {
  const storage = getStorageSafe();
  if (!storage || !identity) return null;
  try {
    const raw = storage.getItem(buildUserScopedKey('cambus_sos_last', identity));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Keep reference up to 6 hours so sender can track admin acknowledgement
    if (!parsed?.alertId || Date.now() - Number(parsed.createdAtMs || 0) > 6 * 60 * 60 * 1000) {
      storage.removeItem(buildUserScopedKey('cambus_sos_last', identity));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredOwnSosAlert(identity, record) {
  const storage = getStorageSafe();
  if (!storage || !identity) return;
  try {
    if (!record) {
      storage.removeItem(buildUserScopedKey('cambus_sos_last', identity));
      return;
    }
    storage.setItem(buildUserScopedKey('cambus_sos_last', identity), JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
}

async function resolveCallerClaimsContext(profile) {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required before sending an SOS alert.');
  }

  let claims = {};
  try {
    let tokenRes = await currentUser.getIdTokenResult();
    claims = tokenRes?.claims || {};
    if (!claims.tenantId || !claims.role) {
      await currentUser.getIdToken(true);
      tokenRes = await currentUser.getIdTokenResult();
      claims = tokenRes?.claims || {};
    }
  } catch {
    claims = {};
  }

  const claimTenantId = claims.tenantId != null ? sanitizeTenantSlug(claims.tenantId) : null;
  if (!claimTenantId) {
    throw new Error('Session security claims are not synced yet (missing tenantId). Please sign out, sign back in, and retry.');
  }

  const tokenRole = claims.role != null ? String(claims.role).toLowerCase().trim() : '';
  const profileRole = String(profile?.role || '').toLowerCase().trim();
  const role = tokenRole || profileRole || 'student';

  const tokenEmail = String(currentUser.email || '').trim();
  const profileEmail = String(profile?.email || '').trim();

  return {
    currentUser,
    uid: currentUser.uid,
    tokenEmail: tokenEmail || profileEmail.toLowerCase(),
    emailLower: (tokenEmail || profileEmail).toLowerCase(),
    role,
    rtdbTenantId: claimTenantId,
    firestoreTenantId: claimTenantId
  };
}

function getDeviceCoordinates() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (coords) => {
      if (settled) return;
      settled = true;
      resolve(coords);
    };

    const timer = setTimeout(() => finish(null), GEOLOCATION_TIMEOUT_MS + 250);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          const lat = pos?.coords?.latitude;
          const lng = pos?.coords?.longitude;
          if (isValidCoordPair(lat, lng)) {
            finish({ lat: Number(lat), lng: Number(lng) });
          } else {
            finish(null);
          }
        },
        () => {
          clearTimeout(timer);
          finish(null);
        },
        {
          enableHighAccuracy: true,
          timeout: GEOLOCATION_TIMEOUT_MS,
          maximumAge: 15000
        }
      );
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

async function resolveEmergencyLocation({ busId, activeBus }) {
  // 1. Live phone GPS first (fast 3.5s cap)
  const phoneCoords = await getDeviceCoordinates();
  if (phoneCoords) {
    return {
      lat: phoneCoords.lat,
      lng: phoneCoords.lng,
      locationSource: 'device_gps'
    };
  }

  // 2. Fallback to bus's in-memory live GPS state
  if (isValidCoordPair(activeBus?.location?.lat, activeBus?.location?.lng)) {
    return {
      lat: Number(activeBus.location.lat),
      lng: Number(activeBus.location.lng),
      locationSource: 'bus_rtdb_fallback'
    };
  }

  // 3. Fallback to one-shot RTDB read for assigned bus
  if (busId && rtdb) {
    try {
      const snap = await rtdbGet(rtdbRef(rtdb, getRtdbLocationPath(busId)));
      if (snap.exists()) {
        const val = snap.val();
        if (isValidCoordPair(val?.lat, val?.lng)) {
          return {
            lat: Number(val.lat),
            lng: Number(val.lng),
            locationSource: 'bus_rtdb_fallback'
          };
        }
      }
    } catch {
      // continue to Firestore fallback
    }
  }

  // 4. Fallback to cached/stored Firestore bus location
  if (busId) {
    try {
      const busDoc = await getBus(busId);
      if (isValidCoordPair(busDoc?.location?.lat, busDoc?.location?.lng)) {
        return {
          lat: Number(busDoc.location.lat),
          lng: Number(busDoc.location.lng),
          locationSource: 'bus_rtdb_fallback'
        };
      }
    } catch {
      // ignore fallback errors; never block SOS dispatch
    }
  }

  return {
    lat: null,
    lng: null,
    locationSource: 'unavailable'
  };
}

/**
 * Triggers an SOS alert:
 * 1. Enforces client cooldown & resolves GPS with automatic bus RTDB fallback.
 * 2. Writes atomically to RTDB (`tenants/{tenantId}/sos_cooldowns/{uid}` + `tenants/{tenantId}/active_sos/{alertId}`).
 * 3. Persists permanent audit document to Firestore (`sos_alerts/{alertId}` or tenant-scoped path).
 */
export async function triggerSosAlert({ user, profile, activeBus = null } = {}) {
  const effectiveProfile = profile || user || {};
  const ctx = await resolveCallerClaimsContext(effectiveProfile);

  const localRemainMs = getRemainingSosCooldownMs(ctx.uid);
  if (localRemainMs > 0) {
    const secs = Math.ceil(localRemainMs / 1000);
    throw new Error(`Please wait ${secs}s before sending another SOS alert.`);
  }

  const resolvedBusId = String(
    activeBus?.id ||
      effectiveProfile?.assignedBusId ||
      effectiveProfile?.busId ||
      ''
  ).trim();

  const resolvedBusNumber = String(
    activeBus?.number ||
      effectiveProfile?.assignedBusNumber ||
      effectiveProfile?.busNumber ||
      effectiveProfile?.assignedBus ||
      (resolvedBusId ? resolvedBusId : 'Unassigned')
  ).trim();

  const userName = String(
    effectiveProfile?.name ||
      ctx.currentUser?.displayName ||
      ctx.emailLower.split('@')[0] ||
      'Campus User'
  ).trim();

  const phone = String(
    effectiveProfile?.phone ||
      effectiveProfile?.parentPhone ||
      effectiveProfile?.contactNumber ||
      ''
  ).trim();

  const loc = await resolveEmergencyLocation({ busId: resolvedBusId, activeBus });

  const sosCollection = tenantCollection('sos_alerts', ctx.firestoreTenantId);
  const alertRef = doc(sosCollection);
  const alertId = alertRef.id;
  const nowMs = Date.now();

  const basePayload = {
    id: alertId,
    userName,
    userEmail: ctx.tokenEmail,
    userUid: ctx.uid,
    role: ctx.role,
    phone,
    busId: resolvedBusId,
    busNumber: resolvedBusNumber,
    locationSource: loc.locationSource,
    tenantId: ctx.firestoreTenantId,
    rtdbTenantId: ctx.rtdbTenantId,
    status: 'active'
  };

  if (rtdb) {
    const rtdbAlertPayload = {
      ...basePayload,
      ...(loc.lat != null && loc.lng != null ? { lat: loc.lat, lng: loc.lng } : {}),
      timestamp: rtdbServerTimestamp()
    };

    try {
      await rtdbUpdate(rtdbRef(rtdb, `tenants/${ctx.rtdbTenantId}`), {
        [`sos_cooldowns/${ctx.uid}`]: rtdbServerTimestamp(),
        [`active_sos/${alertId}`]: rtdbAlertPayload
      });
    } catch (rtdbErr) {
      const msg = String(rtdbErr?.message || rtdbErr?.code || '');
      if (msg.toLowerCase().includes('permission_denied')) {
        // Sync client cooldown lock if server cooldown blocked the write
        setLocalSosCooldown(ctx.uid, SOS_COOLDOWN_MS);
        throw new Error('SOS cooldown active (60s limit) or account permissions unavailable.');
      }
      throw rtdbErr;
    }
  }

  await setDoc(alertRef, {
    ...basePayload,
    lat: loc.lat,
    lng: loc.lng,
    timestamp: nowMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  setLocalSosCooldown(ctx.uid, SOS_COOLDOWN_MS);
  const storedRecord = {
    alertId,
    firestoreTenantId: ctx.firestoreTenantId,
    rtdbTenantId: ctx.rtdbTenantId,
    createdAtMs: nowMs
  };
  saveStoredOwnSosAlert(ctx.uid, storedRecord);

  return {
    ...basePayload,
    lat: loc.lat,
    lng: loc.lng,
    timestamp: nowMs
  };
}

/**
 * Single-document real-time listener for the sender's own SOS alert status
 * (`active` -> `acknowledged` -> `resolved`). Relies strictly on single-doc `get` rule.
 */
export function subscribeToOwnSosAlert(alertId, firestoreTenantId, onUpdate, onError) {
  if (!alertId) {
    if (onUpdate) onUpdate(null);
    return () => {};
  }

  const ref = tenantDoc('sos_alerts', alertId, firestoreTenantId || getActiveTenantKey());
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate({ id: snap.id, ...snap.data() });
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Resolves the authoritative RTDB tenant key for Admin subscription.
 */
export async function resolveAdminSosTenantId() {
  const currentUser = auth?.currentUser;
  if (!currentUser) return getActiveTenantKey() || 'default';
  try {
    let tokenRes = await currentUser.getIdTokenResult();
    let claims = tokenRes?.claims || {};
    if (!claims.tenantId) {
      await currentUser.getIdToken(true);
      tokenRes = await currentUser.getIdTokenResult();
      claims = tokenRes?.claims || {};
    }
    const claimTenant = claims.tenantId != null ? sanitizeTenantSlug(claims.tenantId) : null;
    if (claimTenant) return claimTenant;
  } catch {
    // ignore claim read error
  }
  return getActiveTenantKey() || 'default';
}

/**
 * Direct Firebase RTDB listener for active SOS alerts (`tenants/{tenantId}/active_sos`).
 * Intentionally stays attached even when the Admin browser tab is hidden/backgrounded
 * so emergency chimes fire immediately; detaches only when explicitly unsubscribed.
 */
export function subscribeToActiveSosRTDB(rtdbTenantId, onUpdate, onError) {
  if (!rtdb || !rtdbTenantId) {
    if (onUpdate) onUpdate([]);
    return () => {};
  }

  const cleanTenant = sanitizeTenantSlug(rtdbTenantId) || 'default';
  const targetPath = `tenants/${cleanTenant}/active_sos`;
  let disposed = false;

  const dbRef = rtdbRef(rtdb, targetPath);
  const unsub = rtdbOnValue(
    dbRef,
    (snap) => {
      if (disposed) return;
      if (!snap.exists()) {
        onUpdate([]);
        return;
      }
      const raw = snap.val() || {};
      const list = Object.entries(raw)
        .filter(([, val]) => val && typeof val === 'object' && val.status !== 'resolved')
        .map(([key, val]) => ({
          ...val,
          id: val.id || key,
          rtdbTenantId: val.rtdbTenantId || cleanTenant
        }))
        .sort((a, b) => {
          if (a.status === 'active' && b.status !== 'active') return -1;
          if (a.status !== 'active' && b.status === 'active') return 1;
          return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
        });
      onUpdate(list);
    },
    (err) => {
      if (!disposed && onError) onError(err);
    }
  );

  return () => {
    disposed = true;
    try {
      unsub();
    } catch {
      // ignore listener cleanup errors
    }
  };
}

export async function acknowledgeSosAlert(alert, adminProfile = {}) {
  if (!alert?.id) return;
  const adminEmail = String(adminProfile?.email || auth?.currentUser?.email || 'admin').toLowerCase().trim();
  const adminName = String(adminProfile?.name || auth?.currentUser?.displayName || adminEmail).trim();
  const firestoreTenantId = alert.tenantId || getActiveTenantKey() || 'default';
  const rtdbTenantId = alert.rtdbTenantId || firestoreTenantId;
  const nowMs = Date.now();

  const fsRef = tenantDoc('sos_alerts', alert.id, firestoreTenantId);
  await updateDoc(fsRef, {
    status: 'acknowledged',
    acknowledgedBy: adminEmail,
    acknowledgedByName: adminName,
    acknowledgedAtMs: nowMs,
    acknowledgedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  if (rtdb) {
    await rtdbUpdate(rtdbRef(rtdb, `tenants/${rtdbTenantId}/active_sos/${alert.id}`), {
      status: 'acknowledged',
      acknowledgedBy: adminEmail,
      acknowledgedByName: adminName,
      acknowledgedAt: nowMs
    });
  }
}

export async function resolveSosAlert(alert, adminProfile = {}) {
  if (!alert?.id) return;
  const adminEmail = String(adminProfile?.email || auth?.currentUser?.email || 'admin').toLowerCase().trim();
  const adminName = String(adminProfile?.name || auth?.currentUser?.displayName || adminEmail).trim();
  const firestoreTenantId = alert.tenantId || getActiveTenantKey() || 'default';
  const rtdbTenantId = alert.rtdbTenantId || firestoreTenantId;

  const fsRef = tenantDoc('sos_alerts', alert.id, firestoreTenantId);
  await updateDoc(fsRef, {
    status: 'resolved',
    resolvedBy: adminEmail,
    resolvedByName: adminName,
    resolvedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  if (rtdb) {
    await rtdbSet(rtdbRef(rtdb, `tenants/${rtdbTenantId}/active_sos/${alert.id}`), null);
  }
}
