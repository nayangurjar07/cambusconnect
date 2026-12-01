// api/bus-location.js
import crypto from 'crypto';
import {
  setSecurityHeaders,
  enforceCors,
  applyRateLimit,
  getFirebaseServerEnv,
  sanitizeDocId,
  sanitizeTrackerId,
  normalizeTenantSlug,
  getPrimaryTenantSlug,
  isRootCollectionTenant,
  parseFirestoreFields,
  verifyFirebaseToken,
  getAuthorizedUserProfile,
  buildBusDocPath
} from './_security.js';

const ACTIVE_SYNC_INTERVAL_MS = 60 * 1000;
const IDLE_SYNC_INTERVAL_MS = 300 * 1000;
const WATCHER_TTL_MS = 45 * 1000;
const MIN_DISPLACEMENT_METERS = 35;
const MAX_CACHED_BUSES = 2000;

const busTelemetryMemoryCache = globalThis.__cambusTelemetryCache || new Map();
globalThis.__cambusTelemetryCache = busTelemetryMemoryCache;

function pruneTelemetryMemoryCache() {
  if (busTelemetryMemoryCache.size <= MAX_CACHED_BUSES) return;
  const now = Date.now();
  for (const [key, entry] of busTelemetryMemoryCache.entries()) {
    const ts = entry.locationData?.timestamp || 0;
    if (now - ts > 15 * 60 * 1000) {
      busTelemetryMemoryCache.delete(key);
    }
  }
}

function pruneAndCountWatchers(entry) {
  const now = Date.now();
  if (!entry.watchers) entry.watchers = new Map();
  for (const [email, expiry] of entry.watchers.entries()) {
    if (expiry < now) {
      entry.watchers.delete(email);
    }
  }
  return entry.watchers.size;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
  const R = 6371e3;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function decrypt(text, key) {
  if (!text) return '';
  const parts = String(text).split(':');
  if (parts.length !== 2) throw new Error('Malformed encrypted payload');
  const iv = Buffer.from(parts[0], 'hex');
  const encryptedText = Buffer.from(parts[1], 'hex');
  const hashedKey = crypto.createHash('sha256').update(key).digest();
  const decipher = crypto.createDecipheriv('aes-256-cbc', hashedKey, iv);
  let decrypted = decipher.update(encryptedText);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString();
}

function isStaffAssignedToBus(userProfile, busFields, busId) {
  if (!userProfile) return false;
  if (['admin', 'owner', 'superadmin'].includes(userProfile.role)) return true;

  const email = userProfile.email.toLowerCase();
  if (userProfile.assignedBusId && String(userProfile.assignedBusId).trim() === String(busId).trim()) {
    return true;
  }
  if (!busFields) return false;

  if (
    busFields.number != null &&
    userProfile.assignedBus &&
    String(busFields.number).trim().toLowerCase() === String(userProfile.assignedBus).trim().toLowerCase()
  ) {
    return true;
  }

  const assignedEmails = [
    busFields.driverEmail,
    busFields.conductorEmail,
    busFields.primaryDriver?.email,
    busFields.secondaryDriver?.email,
    busFields.primaryConductor?.email,
    busFields.secondaryConductor?.email,
    ...(Array.isArray(busFields.driverEmails) ? busFields.driverEmails : []),
    ...(Array.isArray(busFields.conductorEmails) ? busFields.conductorEmails : [])
  ]
    .filter(Boolean)
    .map((item) => String(item).toLowerCase().trim());

  return assignedEmails.includes(email);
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

  const limitCheck = applyRateLimit(req, res, 180, 60 * 1000);
  if (!limitCheck.allowed) {
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again later.',
      retryAfterSeconds: limitCheck.retryAfter
    });
  }

  const { projectId: defaultProjectId, firebaseApiKey, databaseURL } = getFirebaseServerEnv();

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing authorization token header' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();

  const preRequestedTenant = normalizeTenantSlug(req.query?.tenant || req.body?.tenantId) || '';
  let authUser;
  try {
    authUser = await verifyFirebaseToken(idToken, firebaseApiKey, preRequestedTenant);
  } catch {
    return res.status(401).json({ error: 'Authentication failed' });
  }

  const projectId = authUser.projectId || defaultProjectId;
  if (!projectId) {
    return res.status(500).json({ error: 'Server configuration missing Firebase project' });
  }

  const rawEmail = authUser.email || authUser.providerUserInfo?.[0]?.email || '';
  const userProfile = await getAuthorizedUserProfile(idToken, rawEmail, projectId);
  if (!userProfile) {
    return res.status(403).json({ error: 'Access denied: No active authorized profile found' });
  }

  const isPlatformOwner = userProfile.role === 'owner' || userProfile.role === 'superadmin';
  const requestedTenant = normalizeTenantSlug(req.query?.tenant || req.body?.tenantId);
  if (req.query?.tenant && !requestedTenant) {
    return res.status(400).json({ error: 'Invalid tenant identifier' });
  }

  const effectiveTenant =
    isPlatformOwner && requestedTenant ? requestedTenant : userProfile.tenantId || 'default';

  const getCacheKey = (key) =>
    effectiveTenant && effectiveTenant !== 'default' ? `${effectiveTenant}__${key}` : key;

  // ========================================================================
  // POST: DRIVER / CONDUCTOR / ADMIN LIVE GPS BROADCAST
  // ========================================================================
  if (req.method === 'POST') {
    if (!['driver', 'conductor', 'admin', 'owner', 'superadmin'].includes(userProfile.role)) {
      return res.status(403).json({ error: 'Forbidden: Insufficient permissions to broadcast fleet GPS' });
    }

    pruneTelemetryMemoryCache();
    let body;
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    } catch {
      return res.status(400).json({ error: 'Malformed JSON in request body.' });
    }

    const {
      busId,
      busNumber,
      lat,
      lng,
      speed = 0,
      heading = 0,
      accuracy = 10,
      roleTier = 'primary',
      streamSource = 'gps',
      action = 'broadcast'
    } = body;

    const targetKey = sanitizeDocId(busId || busNumber);
    if (!targetKey) {
      return res.status(400).json({ error: 'Invalid or missing busId parameter' });
    }

    // Verify bus exists in caller's tenant and driver/conductor is assigned to this bus
    const busRes = await fetch(buildBusDocPath(projectId, effectiveTenant, targetKey), {
      headers: { 'Authorization': `Bearer ${idToken}` }
    });
    if (!busRes.ok) {
      return res.status(403).json({ error: 'Bus record not found or unauthorized in this campus partition' });
    }

    const busDoc = await busRes.json();
    const busFields = parseFirestoreFields(busDoc.fields);
    const busTenant = normalizeTenantSlug(busFields.tenantId) || effectiveTenant;
    const primarySlug = getPrimaryTenantSlug();
    const tenantMatches =
      busTenant === effectiveTenant ||
      (projectId === defaultProjectId &&
        ['default', primarySlug].includes(busTenant) &&
        ['default', primarySlug].includes(effectiveTenant));
    if (!isPlatformOwner && !tenantMatches) {
      return res.status(403).json({ error: 'Cross-tenant bus telemetry update forbidden' });
    }
    if (!isStaffAssignedToBus(userProfile, busFields, targetKey)) {
      return res.status(403).json({ error: 'Forbidden: Crew member is not assigned to this bus' });
    }

    const authoritativeRole = userProfile.role;
    const authoritativeName = userProfile.name || userProfile.email;
    const authoritativeTier = String(roleTier).toLowerCase() === 'secondary' ? 'secondary' : 'primary';

    const cacheKey = getCacheKey(targetKey);
    const now = Date.now();
    let entry = busTelemetryMemoryCache.get(cacheKey) || {
      locationData: null,
      lastFirestoreSyncAt: 0,
      lastRtdbSyncAt: 0,
      watchers: new Map()
    };

    const activeWatchers = pruneAndCountWatchers(entry);

    if (action === 'stop') {
      entry.locationData = {
        ...(entry.locationData || {}),
        isTracking: false,
        speed: 0,
        timestamp: now,
        activeWatchers
      };
      busTelemetryMemoryCache.set(cacheKey, entry);
      return res.status(200).json({
        success: true,
        stopped: true,
        activeWatchers
      });
    }

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180 ||
      (parsedLat === 0 && parsedLng === 0)
    ) {
      return res.status(400).json({ error: 'Invalid GPS coordinates' });
    }

    let userPriority = 4;
    if (authoritativeRole === 'admin' || isPlatformOwner) userPriority = 1;
    else if (authoritativeRole === 'driver') userPriority = authoritativeTier === 'primary' ? 1 : 2;
    else if (authoritativeRole === 'conductor') userPriority = authoritativeTier === 'primary' ? 3 : 4;

    const existingBroadcaster = entry.locationData?.activeBroadcaster;
    if (
      existingBroadcaster &&
      existingBroadcaster.email &&
      existingBroadcaster.email !== userProfile.email &&
      now - (existingBroadcaster.lastHeartbeat || 0) < 25000 &&
      userPriority > existingBroadcaster.priority
    ) {
      return res.status(200).json({
        success: false,
        isStandby: true,
        activeBroadcaster: existingBroadcaster,
        activeWatchers,
        recommendedIntervalMs: 30000,
        reason: `${existingBroadcaster.name || existingBroadcaster.email} has higher stream priority.`
      });
    }

    const prevLoc = entry.locationData;
    const movedMeters = prevLoc ? haversineMeters(prevLoc.lat, prevLoc.lng, parsedLat, parsedLng) : Infinity;

    const locationPayload = {
      busId: targetKey,
      busNumber: String(busFields.number || busNumber || targetKey).slice(0, 32),
      tenantId: effectiveTenant,
      lat: parsedLat,
      lng: parsedLng,
      speed: Math.min(200, Math.max(0, Math.round(Number(speed) || 0))),
      heading: Math.min(360, Math.max(0, Number(heading) || 0)),
      accuracy: Math.min(5000, Math.max(0, Math.round(Number(accuracy) || 0))),
      isTracking: true,
      timestamp: now,
      source: streamSource === 'simulation' ? 'simulation' : `${authoritativeRole}_phone`,
      activeWatchers,
      mode: activeWatchers > 0 ? 'HIGH_FREQ_WATCHED' : 'ECO_IDLE',
      activeBroadcaster: {
        email: userProfile.email,
        name: authoritativeName,
        role: authoritativeRole,
        roleTier: authoritativeTier,
        priority: userPriority,
        lastHeartbeat: now,
        streamSource: streamSource === 'simulation' ? 'simulation' : 'gps'
      }
    };

    entry.locationData = locationPayload;

    const syncThresholdMs = activeWatchers > 0 ? ACTIVE_SYNC_INTERVAL_MS : IDLE_SYNC_INTERVAL_MS;
    const timeSinceLastSync = now - (entry.lastRtdbSyncAt || 0);
    const shouldPersistToFirebase =
      Boolean(databaseURL) &&
      (timeSinceLastSync >= syncThresholdMs || movedMeters >= MIN_DISPLACEMENT_METERS || !entry.lastRtdbSyncAt);

    let syncedToFirebase = false;
    if (shouldPersistToFirebase) {
      entry.lastRtdbSyncAt = now;
      const rtdbUrl = `${databaseURL.replace(/\/$/, '')}/live_locations/${encodeURIComponent(cacheKey)}.json?auth=${encodeURIComponent(idToken)}`;
      try {
        const putRes = await fetch(rtdbUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(locationPayload)
        });
        syncedToFirebase = putRes.ok;
      } catch (err) {
        console.warn('RTDB throttled write warning:', err.message);
      }
    }

    busTelemetryMemoryCache.set(cacheKey, entry);

    return res.status(200).json({
      success: true,
      isStandby: false,
      syncedToFirebase,
      activeWatchers,
      mode: locationPayload.mode,
      recommendedIntervalMs: activeWatchers > 0 ? 15000 : 60000,
      location: locationPayload
    });
  }

  // ========================================================================
  // GET: AUTHENTICATED TENANT USER READS BUS LOCATION
  // ========================================================================
  const lookupKey = sanitizeDocId(req.query?.busId || req.query?.busNumber);
  if (!lookupKey) {
    return res.status(400).json({ error: 'Invalid or missing parameter: busId' });
  }

  const watch = req.query?.watch ?? 'true';
  const cacheKey = getCacheKey(lookupKey);
  const now = Date.now();
  let entry = busTelemetryMemoryCache.get(cacheKey);
  if (!entry) {
    entry = {
      locationData: null,
      lastFirestoreSyncAt: 0,
      lastRtdbSyncAt: 0,
      watchers: new Map()
    };
    busTelemetryMemoryCache.set(cacheKey, entry);
  }

  if (watch !== 'false' && entry.watchers.size < 5000) {
    entry.watchers.set(userProfile.email, now + WATCHER_TTL_MS);
  }
  const activeWatchers = pruneAndCountWatchers(entry);

  // 1. RAM Cache Hit (< 35s)
  if (entry.locationData && entry.locationData.timestamp && now - entry.locationData.timestamp < 35000) {
    return res.status(200).json({
      ...entry.locationData,
      activeWatchers,
      cacheHit: 'MEMORY'
    });
  }

  // 2. Verify bus in Firestore (authoritative source + tenant check)
  try {
    const busRes = await fetch(buildBusDocPath(projectId, effectiveTenant, lookupKey), {
      headers: { 'Authorization': `Bearer ${idToken}` }
    });

    const busFields = busRes.ok ? parseFirestoreFields((await busRes.json()).fields) : null;
    if (busFields) {
      const busTenant = normalizeTenantSlug(busFields.tenantId) || effectiveTenant;
      const primarySlug = getPrimaryTenantSlug();
      const tenantMatches =
        busTenant === effectiveTenant ||
        (projectId === defaultProjectId &&
          ['default', primarySlug].includes(busTenant) &&
          ['default', primarySlug].includes(effectiveTenant));
      if (!isPlatformOwner && !tenantMatches) {
        return res.status(403).json({ error: 'Access denied for bus outside campus partition' });
      }
    }

    // Check RTDB if configured (verify broadcaster & tenant match)
    if (databaseURL) {
      try {
        const rtdbUrl = `${databaseURL.replace(/\/$/, '')}/live_locations/${encodeURIComponent(cacheKey)}.json?auth=${encodeURIComponent(idToken)}`;
        const cacheRes = await fetch(rtdbUrl);
        if (cacheRes.ok) {
          const rtdbLocation = await cacheRes.json();
          const rtdbBroadcaster = rtdbLocation?.activeBroadcaster?.email;
          const broadcasterValid =
            !busFields ||
            !rtdbBroadcaster ||
            isStaffAssignedToBus({ email: rtdbBroadcaster, role: rtdbLocation?.activeBroadcaster?.role || 'driver' }, busFields, lookupKey);

          if (rtdbLocation && rtdbLocation.lat != null && rtdbLocation.lng != null && broadcasterValid) {
            entry.locationData = { ...rtdbLocation, activeWatchers };
            busTelemetryMemoryCache.set(cacheKey, entry);
            return res.status(200).json({
              ...entry.locationData,
              activeWatchers,
              cacheHit: 'RTDB'
            });
          }
        }
      } catch {
        // Proceed to Firestore / hardware fallback
      }
    }

    if (!busFields) {
      return res.status(404).json({
        error: 'Live location unavailable',
        isTracking: false,
        activeWatchers
      });
    }

    if (busFields.location && busFields.location.lat != null && busFields.location.lng != null) {
      const docLoc = {
        busId: lookupKey,
        tenantId: effectiveTenant,
        lat: Number(busFields.location.lat),
        lng: Number(busFields.location.lng),
        speed: Number(busFields.speed || 0),
        timestamp: Number(busFields.lastUpdated || now),
        isTracking: Boolean(busFields.isTracking),
        activeBroadcaster: busFields.activeBroadcaster || null,
        activeWatchers,
        source: busFields.locationSource || 'firestore_snapshot'
      };
      entry.locationData = docLoc;
      busTelemetryMemoryCache.set(cacheKey, entry);
      return res.status(200).json(docLoc);
    }

    const rawTrackerId = busFields.trackerId || busFields.tracking?.trackerId || '';
    const trackerId = sanitizeTrackerId(rawTrackerId);
    if (!trackerId) {
      return res.status(404).json({
        error: 'Live location for this bus has not started yet.',
        isTracking: false,
        activeWatchers
      });
    }

    let hwProvider = 'mapmyindia';
    let hwEndpointUrl = '';
    let mmiApiKey = (process.env.MAPMYINDIA_API_KEY || '').trim();
    let mmiClientSecret = (process.env.MAPMYINDIA_CLIENT_SECRET || '').trim();

    if (['admin', 'owner', 'superadmin'].includes(userProfile.role)) {
      const settingsPath = isRootCollectionTenant(projectId, effectiveTenant)
        ? 'settings/tracking'
        : `tenants/${encodeURIComponent(effectiveTenant)}/settings/tracking`;
      const settingsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${settingsPath}`;
      const settingsRes = await fetch(settingsUrl, { headers: { 'Authorization': `Bearer ${idToken}` } });
      if (settingsRes.ok) {
        const settingsDoc = await settingsRes.json();
        const settings = parseFirestoreFields(settingsDoc.fields);
        hwProvider = settings.provider || 'mapmyindia';
        hwEndpointUrl = settings.endpointUrl || '';
        const encryptionKey = process.env.ENCRYPTION_KEY;
        if (encryptionKey && settings.apiKeyEncrypted) {
          mmiApiKey = decrypt(settings.apiKeyEncrypted, encryptionKey);
          mmiClientSecret = settings.clientSecretEncrypted ? decrypt(settings.clientSecretEncrypted, encryptionKey) : mmiApiKey;
        }
      }
    }

    if (!mmiApiKey) {
      return res.status(404).json({
        error: 'Live location unavailable',
        isTracking: false,
        activeWatchers
      });
    }

    let hwLat = null;
    let hwLng = null;
    let hwSpeed = 0;
    let hwHeading = 0;

    if (hwProvider === 'traccar' && hwEndpointUrl.startsWith('https://')) {
      const base = hwEndpointUrl.replace(/\/$/, '');
      const posRes = await fetch(`${base}/api/positions?uniqueId=${encodeURIComponent(trackerId)}`, {
        headers: { 'Authorization': `Bearer ${mmiApiKey}` }
      });
      if (!posRes.ok) throw new Error('Traccar telemetry fetch error');
      const positions = await posRes.json();
      const pos = Array.isArray(positions) ? positions[0] : positions;
      if (!pos || pos.latitude == null || pos.longitude == null) throw new Error('No Traccar position');
      hwLat = parseFloat(pos.latitude);
      hwLng = parseFloat(pos.longitude);
      hwSpeed = parseFloat(pos.speed || 0);
      hwHeading = parseFloat(pos.course || pos.heading || 0);
    } else if (hwProvider === 'custom_api' && hwEndpointUrl.startsWith('https://')) {
      const targetUrl = hwEndpointUrl.includes('{deviceId}')
        ? hwEndpointUrl.replaceAll('{deviceId}', encodeURIComponent(trackerId))
        : `${hwEndpointUrl}${hwEndpointUrl.includes('?') ? '&' : '?'}deviceId=${encodeURIComponent(trackerId)}`;
      const customRes = await fetch(targetUrl, {
        headers: { 'Authorization': `Bearer ${mmiApiKey}` }
      });
      if (!customRes.ok) throw new Error('Custom GPS API fetch error');
      const customJson = await customRes.json();
      const point = customJson?.data?.[0] || customJson;
      hwLat = parseFloat(point.lat ?? point.latitude);
      hwLng = parseFloat(point.lng ?? point.lon ?? point.longitude);
      hwSpeed = parseFloat(point.speed || 0);
      hwHeading = parseFloat(point.heading || point.course || 0);
    } else {
      if (!mmiClientSecret) throw new Error('MapmyIndia client secret missing');
      const authRes = await fetch('https://outpost.mapmyindia.com/api/security/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: mmiApiKey,
          client_secret: mmiClientSecret
        })
      });
      if (!authRes.ok) throw new Error('Hardware telemetry auth error');
      const { access_token } = await authRes.json();

      const liveRes = await fetch(
        `https://apis.mapmyindia.com/intouch/v1/${encodeURIComponent(mmiApiKey)}/getLiveData?deviceId=${encodeURIComponent(trackerId)}`,
        { headers: { 'Authorization': `Bearer ${access_token}` } }
      );
      if (!liveRes.ok) throw new Error('Hardware telemetry fetch error');
      const liveData = await liveRes.json();
      const deviceData = liveData?.data?.[0];
      if (!deviceData) throw new Error('No hardware telemetry');
      hwLat = parseFloat(deviceData.latitude);
      hwLng = parseFloat(deviceData.longitude);
      hwSpeed = parseFloat(deviceData.speed || 0);
      hwHeading = parseFloat(deviceData.heading || 0);
    }

    if (!Number.isFinite(hwLat) || !Number.isFinite(hwLng)) {
      throw new Error('Invalid hardware coordinates');
    }

    const hwLocation = {
      busId: lookupKey,
      tenantId: effectiveTenant,
      lat: hwLat,
      lng: hwLng,
      speed: hwSpeed,
      heading: hwHeading,
      isTracking: true,
      timestamp: now,
      activeWatchers,
      source: hwProvider
    };

    entry.locationData = hwLocation;
    busTelemetryMemoryCache.set(cacheKey, entry);
    return res.status(200).json(hwLocation);
  } catch {
    return res.status(404).json({
      error: 'Live location unavailable',
      isTracking: false,
      activeWatchers
    });
  }
}
