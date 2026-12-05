// src/services/transit.js
import {
  auth,
  db,
  rtdb,
  rtdbRef,
  rtdbOnValue,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  runTransaction,
  writeBatch,
  getCountFromServer,
  getActiveTenantKey,
  isDedicatedCampusFirebaseActive,
  PRIMARY_TENANT_SLUG,
  tenantCollection,
  tenantDoc
} from '../config/firebase';
import {
  bumpTenantConfigVersion,
  subscribeToConfigVersion,
  syncVersionedLocalCache
} from '../utils/configVersionCache';

// ==========================================
// CLIENT-SIDE THROTTLE STATE FOR FIREBASE WRITES
// ==========================================
const driverFirestoreSyncState = new Map(); // busId -> { lastSyncAt, lat, lng, activeWatchers, recommendedIntervalMs }

export function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return Infinity;
  const R = 6371e3;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calculateDisplacementMeters(lat1, lng1, lat2, lng2) {
  return calculateDistanceMeters(lat1, lng1, lat2, lng2);
}

// ==========================================
// BUSES
// ==========================================

export function subscribeToBuses(onUpdate, onError) {
  const busesCol = tenantCollection('buses');
  return onSnapshot(busesCol, (snapshot) => {
    const buses = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
    onUpdate(buses);
  }, (err) => {
    console.error("Error listening to buses collection:", err);
    if (onError) onError(err);
  });
}

export function subscribeToBus(busId, onUpdate, onError) {
  if (!busId) return () => {};
  const busDocRef = tenantDoc('buses', busId);
  return onSnapshot(busDocRef, (snapshot) => {
    if (snapshot.exists()) {
      onUpdate({ id: snapshot.id, ...snapshot.data() });
    } else {
      onUpdate(null);
    }
  }, (err) => {
    console.error(`Error listening to bus ${busId}:`, err);
    if (onError) onError(err);
  });
}

const busCache = new Map();
const BUS_CACHE_TTL_MS = 60 * 1000;

export async function getBus(busId) {
  if (!busId) return null;
  const cacheKey = `${getActiveTenantKey()}_${busId}`;

  if (busCache.has(cacheKey)) {
    const { data, timestamp } = busCache.get(cacheKey);
    if (Date.now() - timestamp < BUS_CACHE_TTL_MS) {
      return data;
    } else {
      busCache.delete(cacheKey);
    }
  }

  const busDoc = await getDoc(tenantDoc('buses', busId));
  if (busDoc.exists()) {
    const data = { id: busDoc.id, ...busDoc.data() };
    busCache.set(cacheKey, { data, timestamp: Date.now() });
    return data;
  }
  return null;
}

async function validateBusConstraints(data, currentBusId = null) {
  const snapshot = await getDocs(tenantCollection('buses'));
  const buses = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  for (const bus of buses) {
    if (currentBusId && bus.id === currentBusId) continue;

    if (data.number && bus.number && data.number.trim().toLowerCase() === bus.number.trim().toLowerCase()) {
      throw new Error(`A bus with the number "${data.number}" already exists.`);
    }

    if (data.registrationNumber && bus.registrationNumber && data.registrationNumber.trim().toLowerCase() === bus.registrationNumber.trim().toLowerCase()) {
      throw new Error(`A bus with registration "${data.registrationNumber}" already exists.`);
    }
  }
}

export async function createBus(data) {
  await validateBusConstraints(data);
  const tenantId = getActiveTenantKey();
  const busesCol = tenantCollection('buses', tenantId);
  const docRef = await addDoc(busesCol, {
    number: data.number,
    registrationNumber: data.registrationNumber || '',
    route: data.route || '',
    routeId: data.routeId || '',
    capacity: Number(data.capacity) || 45,
    driver: data.driver || '',
    phone: data.phone || '',
    driverEmail: data.driverEmail || data.primaryDriver?.email || '',
    driverEmails: Array.isArray(data.driverEmails) ? data.driverEmails : [],
    primaryDriver: data.primaryDriver || null,
    secondaryDriver: data.secondaryDriver || null,
    conductor: data.conductor || '',
    conductorPhone: data.conductorPhone || '',
    conductorEmail: data.conductorEmail || data.primaryConductor?.email || '',
    conductorEmails: Array.isArray(data.conductorEmails) ? data.conductorEmails : [],
    primaryConductor: data.primaryConductor || null,
    secondaryConductor: data.secondaryConductor || null,
    status: data.status || 'On Time',
    headcount: Math.min(Number(data.capacity) || 45, Math.max(0, Number(data.headcount) || 0)),
    trackerId: data.trackerId || data.tracking?.trackerId || '',
    tracking: {
      sourceType: data.sourceType || data.tracking?.sourceType || 'driver_phone',
      trackerId: data.trackerId || data.tracking?.trackerId || '',
      isOnline: false
    },
    isTracking: false,
    location: data.location || null,
    speed: data.speed || 0,
    eta: data.eta || '15 min',
    tenantId,
    lastUpdate: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function updateBus(busId, data) {
  await validateBusConstraints(data, busId);
  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  const allowedKeys = [
    'number', 'registrationNumber', 'route', 'routeId', 'capacity',
    'status', 'headcount', 'driver', 'driverName', 'driverEmail', 'driverEmails', 'phone',
    'primaryDriver', 'secondaryDriver', 'conductor', 'conductorName', 'conductorEmail',
    'conductorEmails', 'conductorPhone', 'primaryConductor', 'secondaryConductor',
    'trackerId', 'tracking', 'eta'
  ];
  const updatePayload = { tenantId, updatedAt: serverTimestamp() };
  for (const key of allowedKeys) {
    if (key in data && data[key] !== undefined) {
      updatePayload[key] = data[key];
    }
  }
  if ('capacity' in data) {
    updatePayload.capacity = Number(data.capacity) || 45;
  }
  if ('headcount' in data) {
    updatePayload.headcount = Math.max(0, Number(data.headcount) || 0);
  }
  await updateDoc(busRef, updatePayload);
  busCache.delete(`${tenantId}_${busId}`);
}

export async function updateBusStatus(busId, status) {
  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  await updateDoc(busRef, {
    status,
    lastUpdate: nowTime,
    updatedAt: serverTimestamp()
  });
  busCache.delete(`${tenantId}_${busId}`);
}

export async function updateBusHeadcount(busId, newHeadcount, maxCapacity = null) {
  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  let effectiveCapacity = maxCapacity;

  if (effectiveCapacity === null || effectiveCapacity === undefined) {
    const snap = await getDoc(busRef);
    if (snap.exists()) {
      effectiveCapacity = Number(snap.data().capacity) || 45;
    } else {
      effectiveCapacity = 45;
    }
  }

  const boundedHeadcount = Math.min(effectiveCapacity, Math.max(0, Number(newHeadcount) || 0));
  await updateDoc(busRef, {
    headcount: boundedHeadcount,
    updatedAt: serverTimestamp()
  });
  busCache.delete(`${tenantId}_${busId}`);
  return boundedHeadcount;
}

export async function incrementBusHeadcount(busId, delta, maxCapacity = null) {
  if (!busId) throw new Error('No bus selected.');
  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  const firestoreDb = busRef?.firestore || db;
  if (!firestoreDb) {
    throw new Error('Database instance is not available.');
  }

  const updated = await runTransaction(firestoreDb, async (transaction) => {
    const snap = await transaction.get(busRef);
    if (!snap.exists()) {
      throw new Error("Bus does not exist.");
    }

    const data = snap.data();
    const currentHeadcount = Number(data.headcount) || 0;
    const effectiveCapacity =
      maxCapacity !== null && maxCapacity !== undefined ? Number(maxCapacity) || 45 : (Number(data.capacity) || 45);

    let newHeadcount = currentHeadcount + Number(delta || 0);
    newHeadcount = Math.min(effectiveCapacity, Math.max(0, newHeadcount));

    transaction.update(busRef, {
      headcount: newHeadcount,
      updatedAt: serverTimestamp()
    });

    return newHeadcount;
  });

  busCache.delete(`${tenantId}_${busId}`);
  return updated;
}

/**
 * Removes a single scanned boarding record from the bus ledger, clears its shift
 * anti-passback lock so the student can re-scan if removed by mistake, and
 * optionally decrements the bus headcount atomically.
 */
export async function removeBoardingEntry({
  busId,
  boardingId,
  studentId = '',
  studentEmail = '',
  dateStr = null,
  decrementHeadcount = false,
  maxCapacity = null
}) {
  if (!busId || !boardingId) {
    throw new Error('Bus ID and boarding entry ID are required.');
  }

  const bRef = tenantDoc(`buses/${busId}/boardings`, boardingId);
  await deleteDoc(bRef);

  const effectiveDate = dateStr || new Date().toISOString().split('T')[0];
  const keysToUnlock = new Set();
  if (studentId) keysToUnlock.add(String(studentId).replace(/[/.]/g, '_'));
  if (studentEmail) {
    const cleanEmail = String(studentEmail).toLowerCase().trim();
    keysToUnlock.add(cleanEmail.replace(/[/.]/g, '_'));
  }

  await Promise.all(
    Array.from(keysToUnlock).map((k) =>
      deleteDoc(tenantDoc('boarding_logs', `${effectiveDate}_shift_1_${k}`)).catch(() => {})
    )
  );

  let nextHeadcount = null;
  if (decrementHeadcount) {
    nextHeadcount = await incrementBusHeadcount(busId, -1, maxCapacity);
  }
  return { nextHeadcount };
}

/**
 * Clears all boarding sub-documents on a bus and their associated shift anti-passback
 * lock entries so passes can be scanned fresh on the next run.
 */
export async function clearBusBoardings(busId) {
  if (!busId) return;
  const boardingsColRef = tenantCollection(`buses/${busId}/boardings`);
  const firestoreDb = boardingsColRef?.firestore || db;
  if (!firestoreDb) return;

  const snap = await getDocs(boardingsColRef);
  if (snap.empty) return;

  const batch = writeBatch(firestoreDb);
  const lockRefs = [];
  const todayStr = new Date().toISOString().split('T')[0];

  snap.forEach((d) => {
    batch.delete(d.ref);
    const data = d.data() || {};
    const dStr = data.date || todayStr;
    if (data.studentId) {
      const k = String(data.studentId).replace(/[/.]/g, '_');
      lockRefs.push(tenantDoc('boarding_logs', `${dStr}_shift_1_${k}`));
    }
    if (data.studentEmail) {
      const k = String(data.studentEmail).toLowerCase().trim().replace(/[/.]/g, '_');
      lockRefs.push(tenantDoc('boarding_logs', `${dStr}_shift_1_${k}`));
    }
  });

  await batch.commit();
  await Promise.all(lockRefs.map((ref) => deleteDoc(ref).catch(() => {})));
}

export async function updateBusLocation(busId, lat, lng, speed = 25) {
  const busRef = tenantDoc('buses', busId);
  await updateDoc(busRef, {
    'location.lat': lat,
    'location.lng': lng,
    speed,
    lastUpdate: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    updatedAt: serverTimestamp()
  });
}

/**
 * pollCachedBusLocation
 * Used by Student & Admin portals to fetch live location from the backend RAM cache
 * AND register the viewer as an `activeWatcher` so the driver's phone switches to 15-25s high-frequency mode.
 */
export async function pollCachedBusLocation(busId, watch = true) {
  if (!busId) return null;
  try {
    const currentUser = auth?.currentUser;
    if (!currentUser) return null;
    const token = await currentUser.getIdToken();
    const tenantKey = getActiveTenantKey();
    const res = await fetch(
      `/api/bus-location?busId=${encodeURIComponent(busId)}&watch=${watch ? 'true' : 'false'}&tenant=${encodeURIComponent(tenantKey)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    return null;
  }
}

export async function pollAllCachedBusLocations() {
  try {
    const currentUser = auth?.currentUser;
    if (!currentUser) return null;
    const token = await currentUser.getIdToken();
    const tenantKey = getActiveTenantKey();
    const res = await fetch(
      `/api/bus-location?all=true&tenant=${encodeURIComponent(tenantKey)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.buses && typeof data.buses === 'object' ? data.buses : null;
  } catch {
    return null;
  }
}

export function getRtdbLocationPath(busId = '') {
  const key = getActiveTenantKey();
  const usesRootPath =
    !key ||
    key === 'default' ||
    key === PRIMARY_TENANT_SLUG ||
    isDedicatedCampusFirebaseActive();
  const basePath = usesRootPath ? 'live_locations' : `tenants/${key}/live_locations`;
  return busId ? `${basePath}/${busId}` : basePath;
}

/**
 * subscribeToLiveBusRTDB
 * Direct Firebase RTDB listener on `live_locations/${busId}` (zero Vercel API polling).
 * Automatically pauses/detaches when the browser tab is hidden and re-attaches when visible.
 */
export function subscribeToLiveBusRTDB(busId, onUpdate, onError) {
  if (!busId || !rtdb) {
    if (onUpdate) onUpdate(null);
    return () => {};
  }

  let disposed = false;
  let activeUnsub = null;
  const targetPath = getRtdbLocationPath(busId);

  const detach = () => {
    if (activeUnsub) {
      try { activeUnsub(); } catch { /* ignore */ }
      activeUnsub = null;
    }
  };

  const attach = () => {
    if (disposed || activeUnsub || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
      return;
    }
    try {
      const dbRef = rtdbRef(rtdb, targetPath);
      activeUnsub = rtdbOnValue(
        dbRef,
        (snap) => {
          if (disposed) return;
          if (!snap.exists()) {
            onUpdate(null);
            return;
          }
          const val = snap.val();
          onUpdate(val ? { busId, ...val } : null);
        },
        (err) => {
          if (onError) onError(err);
        }
      );
    } catch (err) {
      if (onError) onError(err);
    }
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      detach();
    } else {
      attach();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }
  attach();

  return () => {
    disposed = true;
    detach();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

/**
 * subscribeToAllLiveBusesRTDB
 * Direct Admin fleet RTDB listener on `live_locations` (replaces N+1 polling).
 * Automatically detaches when tab is hidden and re-attaches on visibilitychange.
 */
export function subscribeToAllLiveBusesRTDB(onUpdate, onError) {
  if (!rtdb) {
    return () => {};
  }

  let disposed = false;
  let activeUnsub = null;
  const targetPath = getRtdbLocationPath('');

  const detach = () => {
    if (activeUnsub) {
      try { activeUnsub(); } catch { /* ignore */ }
      activeUnsub = null;
    }
  };

  const attach = () => {
    if (disposed || activeUnsub || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
      return;
    }
    try {
      const dbRef = rtdbRef(rtdb, targetPath);
      activeUnsub = rtdbOnValue(
        dbRef,
        (snap) => {
          if (disposed) return;
          const raw = snap.exists() ? snap.val() : {};
          onUpdate(raw && typeof raw === 'object' ? raw : {});
        },
        (err) => {
          if (onError) onError(err);
        }
      );
    } catch (err) {
      if (onError) onError(err);
    }
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'hidden') {
      detach();
    } else {
      attach();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibility);
  }
  attach();

  return () => {
    disposed = true;
    detach();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibility);
    }
  };
}

/**
 * updateBusLiveLocation
 * Demand-aware GPS broadcaster for Driver & Conductor portals.
 * 1. Pushes live coordinates to `/api/bus-location` (RAM cache) so watching students/admins get <15s updates with 0 Firestore reads.
 * 2. Throttles direct Firestore `buses/{busId}` writes based on whether anyone is watching:
 *    - Active Watchers > 0: Syncs Firestore every 25 seconds.
 *    - Active Watchers == 0 (Eco Mode): Syncs Firestore only every 120 seconds OR if displacement > 120 meters.
 */
export async function updateBusLiveLocation({
  busId,
  busNumber = '',
  lat,
  lng,
  speed = 0,
  heading = 0,
  accuracy = 10,
  user = null,
  streamSource = 'gps', // 'gps' | 'simulation'
  forceFirestoreSync = false,
  onStandby = null
}) {
  if (!busId || lat == null || lng == null) return { success: false, reason: 'Invalid parameters' };

  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  const userEmail = user?.email?.toLowerCase().trim() || 'anonymous';
  const role = user?.role || 'driver';
  const roleTier = user?.roleTier || 'primary';

  let userPriority = 4;
  if (role === 'driver') {
    userPriority = roleTier === 'primary' ? 1 : 2;
  } else if (role === 'conductor') {
    userPriority = roleTier === 'primary' ? 3 : 4;
  }

  const now = Date.now();
  const prevState = driverFirestoreSyncState.get(busId) || {
    lastSyncAt: 0,
    lat: null,
    lng: null,
    activeWatchers: 0,
    recommendedIntervalMs: 25000
  };

  let activeWatchers = prevState.activeWatchers || 0;
  let recommendedIntervalMs = 25000;

  // Step 1: Push to Backend In-Memory Cache API (Zero Firestore Read/Write cost)
  try {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      const apiRes = await fetch('/api/bus-location', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          busId,
          busNumber: busNumber || busId,
          lat: Number(lat),
          lng: Number(lng),
          speed: Number(speed) || 0,
          heading: Number(heading) || 0,
          accuracy: Number(accuracy) || 10,
          role,
          roleTier,
          userName: user?.name || (role === 'conductor' ? 'Conductor' : 'Driver'),
          tenantId,
          streamSource,
          action: 'broadcast'
        })
      });

      if (apiRes.ok) {
        const apiData = await apiRes.json();
        if (apiData.isStandby) {
          if (onStandby) {
            onStandby({
              isStandby: true,
              activeBroadcaster: apiData.activeBroadcaster
            });
          }
          return {
            success: false,
            isStandby: true,
            activeBroadcaster: apiData.activeBroadcaster,
            reason: apiData.reason
          };
        }
        activeWatchers = Number(apiData.activeWatchers) || 0;
        recommendedIntervalMs = Number(apiData.recommendedIntervalMs) || (activeWatchers > 0 ? 15000 : 60000);
      }
    }
  } catch (apiErr) {
    // Graceful fallback if local dev server doesn't mount /api routes
  }

  // Step 2: Decide if we need to write to Firestore `buses/{busId}`
  const movedMeters = calculateDisplacementMeters(prevState.lat, prevState.lng, Number(lat), Number(lng));
  const timeSinceLastFirestoreWrite = now - (prevState.lastSyncAt || 0);

  // If students/admin are watching -> write every 25s.
  // If nobody is watching -> write only every 90s (to keep Admin online status green) OR if bus moved > 120m.
  const firestoreIntervalMs = activeWatchers > 0 ? 25000 : 90000;
  const shouldWriteFirestore =
    forceFirestoreSync ||
    !prevState.lastSyncAt ||
    timeSinceLastFirestoreWrite >= firestoreIntervalMs ||
    movedMeters >= 120;

  if (!shouldWriteFirestore) {
    driverFirestoreSyncState.set(busId, {
      ...prevState,
      activeWatchers,
      recommendedIntervalMs
    });
    return {
      success: true,
      isStandby: false,
      cachedOnly: true,
      activeWatchers,
      mode: activeWatchers > 0 ? 'HIGH_FREQ_WATCHED' : 'ECO_IDLE',
      recommendedIntervalMs
    };
  }

  // Step 3: Verify Single Active Stream Guard on Firestore only when syncing
  const busSnap = await getDoc(busRef);
  if (!busSnap.exists()) return { success: false, reason: 'Bus record not found' };

  const busData = busSnap.data();
  const currentBroadcaster = busData.activeBroadcaster;

  if (currentBroadcaster && currentBroadcaster.email && currentBroadcaster.email !== userEmail) {
    const isFresh = currentBroadcaster.lastHeartbeat && (now - currentBroadcaster.lastHeartbeat) < 35000;
    if (isFresh && userPriority > currentBroadcaster.priority) {
      if (onStandby) {
        onStandby({
          isStandby: true,
          activeBroadcaster: currentBroadcaster
        });
      }
      return { 
        success: false, 
        isStandby: true, 
        activeBroadcaster: currentBroadcaster,
        reason: `${currentBroadcaster.role === 'driver' ? 'Driver' : 'Conductor'} (${currentBroadcaster.name || currentBroadcaster.email}) has active stream priority.` 
      };
    }
  }

  const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const updatePayload = {
    isTracking: true,
    'location.lat': Number(lat),
    'location.lng': Number(lng),
    speed: Math.max(0, Math.round(Number(speed) || 0)),
    heading: Number(heading) || 0,
    accuracy: Math.round(Number(accuracy) || 10),
    locationSource: streamSource === 'simulation' ? 'simulation' : (role === 'conductor' ? 'conductor_phone' : 'driver_phone'),
    lastUpdate: nowTime,
    lastUpdated: now,
    activeWatchers,
    trackingMode: activeWatchers > 0 ? 'HIGH_FREQ_WATCHED' : 'ECO_IDLE',
    activeBroadcaster: {
      email: userEmail,
      name: user?.name || (role === 'conductor' ? 'Conductor' : 'Driver'),
      role,
      roleTier,
      priority: userPriority,
      lastHeartbeat: now,
      streamSource
    },
    updatedAt: serverTimestamp()
  };

  await updateDoc(busRef, updatePayload);

  driverFirestoreSyncState.set(busId, {
    lastSyncAt: now,
    lat: Number(lat),
    lng: Number(lng),
    activeWatchers,
    recommendedIntervalMs
  });

  return {
    success: true,
    isStandby: false,
    cachedOnly: false,
    activeWatchers,
    mode: activeWatchers > 0 ? 'HIGH_FREQ_WATCHED' : 'ECO_IDLE',
    recommendedIntervalMs
  };
}

/**
 * releaseBusLiveStream
 * Cleans up activeBroadcaster in both Backend Cache and Firestore.
 */
export async function releaseBusLiveStream(busId, userEmail) {
  if (!busId) return;
  const tenantId = getActiveTenantKey();
  driverFirestoreSyncState.delete(busId);
  try {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      const token = await currentUser.getIdToken();
      fetch('/api/bus-location', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ busId, tenantId, action: 'stop' })
      }).catch(() => {});
    }

    const busRef = tenantDoc('buses', busId, tenantId);
    const busSnap = await getDoc(busRef);
    if (busSnap.exists()) {
      const data = busSnap.data();
      const cleanEmail = userEmail ? String(userEmail).toLowerCase().trim() : '';
      if (!cleanEmail || data.activeBroadcaster?.email === cleanEmail) {
        await updateDoc(busRef, {
          isTracking: false,
          activeBroadcaster: null,
          speed: 0,
          trackingMode: 'OFFLINE',
          lastUpdate: 'Shift ended',
          updatedAt: serverTimestamp()
        });
      }
    }
  } catch (err) {
    console.warn("Failed to release bus live stream:", err);
  }
}

/**
 * getBusTrackingHealth
 * Evaluates live location health. Supports Eco Mode (120s heartbeat) without falsely marking active buses offline.
 */
export function getBusTrackingHealth(bus, staleThresholdSeconds = 110) {
  if (!bus) {
    return {
      isLive: false,
      status: 'OFFLINE',
      badgeColor: 'rose',
      label: 'Unavailable',
      detail: 'No vehicle data',
      lastSeenText: 'Never started',
      broadcasterLabel: 'Unassigned',
      diffSeconds: Infinity
    };
  }

  const hasCoords = bus.location && 
    typeof bus.location.lat === 'number' && 
    typeof bus.location.lng === 'number' &&
    !isNaN(bus.location.lat) && 
    !isNaN(bus.location.lng) &&
    bus.location.lat >= -90 && bus.location.lat <= 90 &&
    bus.location.lng >= -180 && bus.location.lng <= 180;

  if (!hasCoords) {
    return {
      isLive: false,
      status: 'NO_LOCATION',
      badgeColor: 'rose',
      label: 'Location Unavailable',
      detail: 'GPS coordinates missing',
      lastSeenText: 'Never started',
      broadcasterLabel: bus.driver ? `Driver: ${bus.driver}` : 'Unassigned Crew',
      diffSeconds: Infinity
    };
  }

  let lastTimestampMs = 0;
  if (typeof bus.lastUpdated === 'number' && bus.lastUpdated > 0) {
    lastTimestampMs = bus.lastUpdated;
  } else if (bus.activeBroadcaster?.lastHeartbeat && typeof bus.activeBroadcaster.lastHeartbeat === 'number') {
    lastTimestampMs = bus.activeBroadcaster.lastHeartbeat;
  } else if (bus.updatedAt?.toMillis) {
    lastTimestampMs = bus.updatedAt.toMillis();
  } else if (bus.updatedAt?.toDate) {
    lastTimestampMs = bus.updatedAt.toDate().getTime();
  } else if (bus.updatedAt) {
    lastTimestampMs = new Date(bus.updatedAt).getTime();
  }

  const now = Date.now();
  const diffSec = lastTimestampMs > 0 ? Math.max(0, Math.floor((now - lastTimestampMs) / 1000)) : Infinity;

  let lastSeenText = 'Never started';
  if (lastTimestampMs > 0 && !isNaN(lastTimestampMs)) {
    if (diffSec < 5) lastSeenText = 'Just now';
    else if (diffSec < 60) lastSeenText = `${diffSec}s ago`;
    else if (diffSec < 3600) lastSeenText = `${Math.floor(diffSec / 60)}m ago`;
    else lastSeenText = `${Math.floor(diffSec / 3600)}h ago`;
  } else if (bus.lastUpdate) {
    lastSeenText = String(bus.lastUpdate);
  }

  const broadcaster = bus.activeBroadcaster;
  const hwId = bus.trackerId || bus.tracking?.trackerId;
  const isHwSource =
    bus.tracking?.sourceType === 'hardware_gps' ||
    ['traccar', 'mapmyindia', 'custom_api'].includes(bus.locationSource);

  const broadcasterLabel = broadcaster
    ? `${broadcaster.roleTier === 'secondary' ? 'Secondary' : 'Primary'} ${broadcaster.role === 'conductor' ? 'Conductor' : 'Driver'}${broadcaster.name ? ` (${broadcaster.name})` : ''}`
    : isHwSource
    ? `Hardware GPS${hwId ? ` (#${hwId})` : ''}`
    : (bus.driver ? `Driver: ${bus.driver}` : 'Unassigned Crew');

  const isExplicitlyTracking = bus.isTracking === true || Boolean(broadcaster) || isHwSource;

  if (diffSec <= staleThresholdSeconds && bus.isTracking !== false) {
    const isEco = bus.trackingMode === 'ECO_IDLE' && (bus.activeWatchers || 0) === 0;
    return {
      isLive: true,
      status: 'LIVE',
      badgeColor: 'emerald',
      label: isEco ? 'Live · Eco' : 'Live',
      detail: `Broadcasting (${lastSeenText})`,
      diffSeconds: diffSec,
      lastSeenText,
      broadcasterLabel,
      broadcaster
    };
  }

  if (diffSec <= staleThresholdSeconds * 2.5 && isExplicitlyTracking) {
    return {
      isLive: false,
      status: 'STALE',
      badgeColor: 'amber',
      label: 'Signal Stale',
      detail: `Heartbeat delayed (${lastSeenText})`,
      diffSeconds: diffSec,
      lastSeenText,
      broadcasterLabel,
      broadcaster
    };
  }

  return {
    isLive: false,
    status: 'OFFLINE',
    badgeColor: 'rose',
    label: 'Location Unavailable',
    detail: lastTimestampMs > 0 ? `Offline (Last seen ${lastSeenText})` : 'Never started',
    diffSeconds: diffSec,
    lastSeenText,
    broadcasterLabel,
    broadcaster
  };
}

export function getBusesTrackingSummary(buses = [], staleThresholdSeconds = 110) {
  const liveBuses = [];
  const unavailableBuses = [];
  const staleBuses = [];

  buses.forEach(bus => {
    const health = getBusTrackingHealth(bus, staleThresholdSeconds);
    const enrichedBus = { ...bus, trackingHealth: health };

    if (health.isLive) {
      liveBuses.push(enrichedBus);
    } else {
      unavailableBuses.push(enrichedBus);
      if (health.status === 'STALE') {
        staleBuses.push(enrichedBus);
      }
    }
  });

  return {
    total: buses.length,
    liveCount: liveBuses.length,
    unavailableCount: unavailableBuses.length,
    staleCount: staleBuses.length,
    liveBuses,
    unavailableBuses,
    staleBuses,
    hasUnavailableBuses: unavailableBuses.length > 0,
    hasLiveBuses: liveBuses.length > 0
  };
}

export function findMatchingRouteForBus(bus, routes = []) {
  if (!bus || !Array.isArray(routes) || routes.length === 0) return null;
  const targetId = String(bus.routeId || '').trim();
  const targetName = String(bus.route || '').trim().toLowerCase();
  return (
    routes.find((r) => (targetId && r.id === targetId) || (targetName && String(r.name || '').trim().toLowerCase() === targetName)) ||
    null
  );
}

export function getNearestRouteStop(bus, routesOrRoute = []) {
  const rawLat = bus?.location?.lat;
  const rawLng = bus?.location?.lng;
  const lat = typeof rawLat === 'number' ? rawLat : parseFloat(rawLat);
  const lng = typeof rawLng === 'number' ? rawLng : parseFloat(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }

  const route = Array.isArray(routesOrRoute) ? findMatchingRouteForBus(bus, routesOrRoute) : routesOrRoute;
  const candidateStops = Array.isArray(route?.stops) ? route.stops : [];

  let nearest = null;
  let minDist = Infinity;

  for (const stop of candidateStops) {
    const sLat = Number(stop?.lat ?? stop?.latitude);
    const sLng = Number(stop?.lng ?? stop?.longitude ?? stop?.lon);
    if (!Number.isFinite(sLat) || !Number.isFinite(sLng) || (sLat === 0 && sLng === 0)) continue;
    const dist = calculateDistanceMeters(lat, lng, sLat, sLng);
    if (dist < minDist) {
      minDist = dist;
      nearest = stop;
    }
  }

  if (!nearest || !Number.isFinite(minDist)) {
    return null;
  }

  const distLabel = minDist < 1000 ? `${Math.round(minDist)} m` : `${(minDist / 1000).toFixed(1)} km`;
  return {
    name: nearest.name || nearest.landmark || 'Route Stop',
    landmark: nearest.landmark || '',
    distanceMeters: minDist,
    label: `Near ${nearest.name || nearest.landmark} (${distLabel})`
  };
}

export function getFleetMotionState(bus, healthOverride = null) {
  const health = healthOverride || getBusTrackingHealth(bus, 110);
  const rawLat = bus?.location?.lat;
  const rawLng = bus?.location?.lng;
  const lat = typeof rawLat === 'number' ? rawLat : parseFloat(rawLat);
  const lng = typeof rawLng === 'number' ? rawLng : parseFloat(rawLng);
  const hasGps = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

  if (!hasGps || !health?.isLive || bus?.isTracking === false) {
    return {
      code: 'OFFLINE',
      label: 'Offline',
      variant: 'neutral',
      hasGps,
      health
    };
  }

  const speed = Number(bus?.speed) || 0;
  if (speed > 2) {
    return {
      code: 'MOVING',
      label: 'Moving',
      variant: 'success',
      hasGps: true,
      health
    };
  }

  return {
    code: 'STOPPED',
    label: 'Stopped',
    variant: 'warning',
    hasGps: true,
    health
  };
}

export function mergeBusWithTelemetry(bus, overlay = {}) {
  const cached = overlay[bus.id] || overlay[bus.number];
  const baseMs = typeof bus.lastUpdated === 'number'
    ? bus.lastUpdated
    : (bus.updatedAt?.toMillis ? bus.updatedAt.toMillis() : 0);

  if (cached && cached.timestamp && cached.timestamp >= baseMs) {
    const stopped = cached.active === false || cached.isTracking === false;
    return {
      ...bus,
      ...(cached.lat != null && cached.lng != null ? { location: { lat: cached.lat, lng: cached.lng } } : {}),
      speed: stopped ? 0 : (cached.speed ?? bus.speed),
      dayKm: cached.dayKm ?? bus.dayKm,
      isTracking: !stopped,
      lastUpdated: cached.timestamp,
      locationSource: cached.source || bus.locationSource,
      activeWatchers: cached.activeWatchers ?? bus.activeWatchers,
      activeBroadcaster: stopped ? null : (cached.activeBroadcaster || bus.activeBroadcaster)
    };
  }
  return bus;
}

export function getBusTimestampMs(bus) {
  if (!bus) return 0;
  if (typeof bus.lastUpdated === 'number' && bus.lastUpdated > 0) return bus.lastUpdated;
  if (typeof bus.activeBroadcaster?.lastHeartbeat === 'number' && bus.activeBroadcaster.lastHeartbeat > 0) {
    return bus.activeBroadcaster.lastHeartbeat;
  }
  if (typeof bus.updatedAt?.toMillis === 'function') return bus.updatedAt.toMillis();
  if (typeof bus.updatedAt?.toDate === 'function') return bus.updatedAt.toDate().getTime();
  return 0;
}

export function formatTelemetryDateTime(bus) {
  const ts = getBusTimestampMs(bus);
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export function getBusByNumber(buses = [], busNumberQuery = '') {
  if (!busNumberQuery) return null;
  const q = String(busNumberQuery).toLowerCase().trim();
  return buses.find(b => 
    String(b.number || '').toLowerCase().trim() === q ||
    String(b.id || '').toLowerCase().trim() === q ||
    String(b.registrationNumber || '').toLowerCase().trim() === q
  ) || null;
}

export async function deleteBus(busId) {
  const tenantId = getActiveTenantKey();
  const busRef = tenantDoc('buses', busId, tenantId);
  await deleteDoc(busRef);
  busCache.delete(`${tenantId}_${busId}`);
}

// ==========================================
// ROUTES
// ==========================================

export const DEFAULT_ROUTES = [];
const routeSubscribers = new Map(); // tenantKey -> { callbacks: Set<onUpdate>, unsubVersion }

function getRoutesCacheStorageKey(tenantKey) {
  return `cambus_routes_v2_${tenantKey || 'default'}`;
}

export function invalidateRoutesCache(tenantKey = getActiveTenantKey()) {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(`cambus_routes_v1_${tenantKey || 'default'}`);
      window.localStorage.removeItem(getRoutesCacheStorageKey(tenantKey));
    } catch {
      // ignore
    }
  }
}

async function fetchRoutesFromFirestore(tenantKey = getActiveTenantKey()) {
  const snapshot = await getDocs(query(tenantCollection('routes', tenantKey)));
  const list = [];
  if (!snapshot.empty) {
    snapshot.forEach((docSnap) => {
      list.push({ id: docSnap.id, ...docSnap.data() });
    });
    list.sort((a, b) => (a.code || a.name || '').localeCompare(b.code || b.name || ''));
  }
  return list;
}

export function subscribeToRoutes(onUpdate, onError) {
  const tenantKey = getActiveTenantKey();
  const storageKey = getRoutesCacheStorageKey(tenantKey);
  let entry = routeSubscribers.get(tenantKey);

  if (!entry) {
    entry = {
      callbacks: new Set(),
      latestList: null,
      unsubVersion: null
    };

    const emitList = (list) => {
      entry.latestList = list;
      entry.callbacks.forEach((cb) => {
        try { cb(list); } catch { /* ignore */ }
      });
    };

    entry.unsubVersion = subscribeToConfigVersion(tenantKey, (remoteVersion) => {
      syncVersionedLocalCache({
        storageKey,
        remoteVersion,
        fetchFresh: () => fetchRoutesFromFirestore(tenantKey)
      })
        .then((res) => emitList(res.data))
        .catch((err) => {
          console.warn('Routes sync error:', err);
          if (onError) onError(err);
        });
    });

    routeSubscribers.set(tenantKey, entry);

    // Immediate cold boot hydration from localStorage / single Firestore fallback prior to RTDB handshake
    syncVersionedLocalCache({
      storageKey,
      remoteVersion: 0,
      fetchFresh: () => fetchRoutesFromFirestore(tenantKey)
    })
      .then((res) => {
        if (!entry.latestList) emitList(res.data);
      })
      .catch((err) => {
        console.warn('Initial routes fetch error, using defaults:', err);
        emitList(DEFAULT_ROUTES);
        if (onError) onError(err);
      });
  }

  entry.callbacks.add(onUpdate);
  if (entry.latestList) {
    onUpdate(entry.latestList);
  }

  return () => {
    const current = routeSubscribers.get(tenantKey);
    if (!current) return;
    current.callbacks.delete(onUpdate);
    if (current.callbacks.size === 0) {
      if (current.unsubVersion) {
        try { current.unsubVersion(); } catch { /* ignore */ }
      }
      routeSubscribers.delete(tenantKey);
    }
  };
}

async function validateRouteConstraints(routeData, currentRouteId = null) {
  const snapshot = await getDocs(tenantCollection('routes'));
  const routes = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  for (const route of routes) {
    if (currentRouteId && route.id === currentRouteId) continue;

    if (routeData.code && route.code && routeData.code.trim().toLowerCase() === route.code.trim().toLowerCase()) {
      throw new Error(`A route with code "${routeData.code}" already exists.`);
    }

    if (routeData.name && route.name && routeData.name.trim().toLowerCase() === route.name.trim().toLowerCase()) {
      throw new Error(`A route with name "${routeData.name}" already exists.`);
    }
  }
}

export async function createRoute(routeData) {
  await validateRouteConstraints(routeData);
  const tenantId = getActiveTenantKey();
  const collectionRef = tenantCollection('routes', tenantId);
  const payload = {
    code: routeData.code || 'R',
    name: routeData.name || 'New Route',
    active: routeData.active !== false,
    assignedShiftIds: routeData.assignedShiftIds || ['shift_1'],
    stops: Array.isArray(routeData.stops) ? routeData.stops : [],
    tenantId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
  const docRef = await addDoc(collectionRef, payload);
  invalidateRoutesCache(tenantId);
  await bumpTenantConfigVersion(tenantId);
  return { id: docRef.id, ...payload };
}

export async function updateRoute(routeId, routeData) {
  await validateRouteConstraints(routeData, routeId);
  const tenantId = getActiveTenantKey();
  const docRef = tenantDoc('routes', routeId, tenantId);
  const allowedKeys = ['code', 'name', 'active', 'assignedShiftIds', 'stops'];
  const payload = {
    tenantId,
    updatedAt: serverTimestamp()
  };
  for (const key of allowedKeys) {
    if (key in routeData && routeData[key] !== undefined) {
      payload[key] = routeData[key];
    }
  }
  await setDoc(docRef, payload, { merge: true });
  invalidateRoutesCache(tenantId);
  await bumpTenantConfigVersion(tenantId);
}

export async function deleteRoute(routeId) {
  const tenantId = getActiveTenantKey();
  const docRef = tenantDoc('routes', routeId, tenantId);
  await deleteDoc(docRef);
  invalidateRoutesCache(tenantId);
  await bumpTenantConfigVersion(tenantId);
}

export async function seedDefaultRoutesIfEmpty() {
  const tenantId = getActiveTenantKey();
  const snapshot = await getDocs(tenantCollection('routes', tenantId));
  if (snapshot.empty) {
    for (const r of DEFAULT_ROUTES) {
      const docRef = tenantDoc('routes', r.id, tenantId);
      await setDoc(docRef, {
        ...r,
        tenantId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    invalidateRoutesCache(tenantId);
    await bumpTenantConfigVersion(tenantId);
  }
}

// ==========================================
// TRIPS / BOARDINGS
// ==========================================

export async function logBoarding(data = {}) {
  const tenantId = getActiveTenantKey();
  const studentId = String(
    data.studentId ||
    data.enrollmentId ||
    data.enrollment ||
    data.collegeId ||
    data.id ||
    data.studentEmail ||
    data.email ||
    'unknown'
  );
  const studentName = String(data.studentName || data.name || data.studentEmail || data.email || 'Student');
  const studentEmail = String(data.studentEmail || data.email || '').toLowerCase().trim();
  const busId = String(data.busId || '');
  const busNumber = String(data.busNumber || '');
  const routeName = String(data.routeName || data.route || '');

  const payload = {
    studentId,
    studentName,
    studentEmail,
    busId,
    busNumber,
    routeName,
    tenantId,
    timestamp: serverTimestamp()
  };

  const col = tenantCollection('trips', tenantId);
  const docRef = await addDoc(col, payload);

  try {
    const dailyCol = tenantCollection('daily_boardings', tenantId);
    await addDoc(dailyCol, {
      studentId,
      studentName,
      studentEmail,
      busId,
      busNumber,
      routeName,
      tenantId,
      date: new Date().toISOString().split('T')[0],
      timestamp: serverTimestamp()
    });
  } catch (e) {
    console.warn("Could not log daily boarding record:", e);
  }

  return docRef.id;
}

const tripsCountCache = new Map();
const TRIPS_COUNT_CACHE_TTL_MS = 3 * 60 * 1000;

export async function getStudentTripsCount(studentId) {
  if (!studentId) return 0;
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const monthKey = `${startOfMonth.getFullYear()}-${String(startOfMonth.getMonth() + 1).padStart(2, '0')}`;
  const cacheKey = `${getActiveTenantKey()}:${String(studentId).toLowerCase().trim()}:${monthKey}`;
  const cached = tripsCountCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < TRIPS_COUNT_CACHE_TTL_MS) {
    return cached.count;
  }

  try {
    // Single-field equality query requires zero composite indexes (prevents 400 failed-precondition across tenants)
    const col = tenantCollection('trips');
    const q = query(col, where('studentId', '==', studentId));
    const snap = await getDocs(q);
    let count = 0;
    if (!snap.empty) {
      snap.forEach((docItem) => {
        const data = docItem.data();
        const ts = data.timestamp?.toDate
          ? data.timestamp.toDate()
          : data.timestamp
          ? new Date(data.timestamp)
          : null;
        if (!ts || ts >= startOfMonth) {
          count += 1;
        }
      });
    }
    tripsCountCache.set(cacheKey, { count, fetchedAt: Date.now() });
    return count;
  } catch (err) {
    console.warn('[TransitService] Error fetching student trips:', err);
    return 0;
  }
}
