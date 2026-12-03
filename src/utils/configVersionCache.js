// src/utils/configVersionCache.js
// Shared RTDB-backed instant configVersion invalidation + localStorage cache helper
import {
  auth,
  rtdb,
  rtdbRef,
  rtdbOnValue,
  rtdbSet,
  onAuthStateChanged,
  getActiveTenantKey
} from '../config/firebase';
import {
  getRtdbConfigVersionPath,
  readVersionedLocalCache,
  writeVersionedLocalCache,
  syncVersionedLocalCache
} from './versionedCacheCore.mjs';

export {
  getRtdbConfigVersionPath,
  readVersionedLocalCache,
  writeVersionedLocalCache,
  syncVersionedLocalCache
};

export const DEFAULT_LEAFLET_TILE_URL =
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export const DEFAULT_MAP_PROVIDER =
  String((typeof import.meta !== 'undefined' ? import.meta.env?.VITE_DEFAULT_MAP_PROVIDER : '') || '')
    .trim()
    .toLowerCase() === 'leaflet'
    ? 'leaflet'
    : 'google';

export function resolveMapProvider(rawProvider) {
  const normalized = String(rawProvider || '').trim().toLowerCase();
  if (normalized === 'leaflet' || normalized === 'google') return normalized;
  return DEFAULT_MAP_PROVIDER;
}

export function getDefaultNeutralMapCenter() {
  const envLat = Number(import.meta.env?.VITE_DEFAULT_MAP_LAT);
  const envLng = Number(import.meta.env?.VITE_DEFAULT_MAP_LNG);
  if (
    Number.isFinite(envLat) &&
    Number.isFinite(envLng) &&
    !(envLat === 0 && envLng === 0) &&
    envLat >= -90 &&
    envLat <= 90 &&
    envLng >= -180 &&
    envLng <= 180
  ) {
    return { lat: envLat, lng: envLng, isFallbackCentroid: false };
  }
  return { lat: 20.5937, lng: 78.9629, isFallbackCentroid: true };
}

/**
 * Writes Date.now() to RTDB `tenants/${tenantId}/meta/configVersion` (or `meta/configVersion` for 'default')
 * and broadcasts a local window event so the triggering admin tab syncs instantaneously too.
 */
export async function bumpTenantConfigVersion(tenantId = null) {
  const targetTenant = String(tenantId || getActiveTenantKey() || 'default').trim().toLowerCase() || 'default';
  const nextVersion = Date.now();
  const versionPath = getRtdbConfigVersionPath(targetTenant);

  if (rtdb) {
    try {
      await rtdbSet(rtdbRef(rtdb, versionPath), nextVersion);
    } catch (err) {
      console.warn('[ConfigVersion] Failed bumping RTDB configVersion:', err?.message);
    }
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('cambus-config-version-bumped', {
          detail: { tenantId: targetTenant, version: nextVersion }
        })
      );
    } catch {
      // ignore event error
    }
  }

  return nextVersion;
}

// Shared per-tenant lightweight 10-byte RTDB configVersion watcher (auto-detached when tab hidden)
const activeWatchersByTenant = new Map(); // tenantId -> { listeners: Set, detachRtdb, unsubAuth, visHandler, bumpHandler, lastVersion }

export function subscribeToConfigVersion(tenantId = 'default', onVersionChange) {
  const cleanTenant = String(tenantId || 'default').trim().toLowerCase() || 'default';
  let entry = activeWatchersByTenant.get(cleanTenant);

  if (!entry) {
    entry = {
      listeners: new Set(),
      lastVersion: undefined,
      detachRtdb: null,
      unsubAuth: null,
      visHandler: null,
      bumpHandler: null
    };

    const emitVersion = (val) => {
      const normalized = val == null ? 0 : Number(val) || 0;
      if (entry.lastVersion === normalized) return;
      entry.lastVersion = normalized;
      entry.listeners.forEach((cb) => {
        try { cb(normalized); } catch { /* ignore */ }
      });
    };

    const attachRtdb = () => {
      if (
        entry.detachRtdb ||
        !rtdb ||
        !auth?.currentUser ||
        (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      ) {
        return;
      }
      try {
        const dbRef = rtdbRef(rtdb, getRtdbConfigVersionPath(cleanTenant));
        entry.detachRtdb = rtdbOnValue(
          dbRef,
          (snap) => {
            emitVersion(snap.exists() ? snap.val() : 0);
          },
          () => {
            // ignore transient permission/offline error prior to token refresh
          }
        );
      } catch {
        // ignore missing RTDB url
      }
    };

    const detachRtdb = () => {
      if (entry.detachRtdb) {
        try { entry.detachRtdb(); } catch { /* ignore */ }
        entry.detachRtdb = null;
      }
    };

    if (auth) {
      entry.unsubAuth = onAuthStateChanged(auth, (u) => {
        detachRtdb();
        if (u) attachRtdb();
      });
    }

    if (typeof document !== 'undefined') {
      entry.visHandler = () => {
        if (document.visibilityState === 'hidden') {
          detachRtdb();
        } else {
          attachRtdb();
        }
      };
      document.addEventListener('visibilitychange', entry.visHandler);
    }

    if (typeof window !== 'undefined') {
      entry.bumpHandler = (e) => {
        if (e?.detail?.tenantId === cleanTenant && e?.detail?.version) {
          emitVersion(e.detail.version);
        }
      };
      window.addEventListener('cambus-config-version-bumped', entry.bumpHandler);
    }

    activeWatchersByTenant.set(cleanTenant, entry);
    attachRtdb();
  }

  entry.listeners.add(onVersionChange);
  if (entry.lastVersion !== undefined) {
    onVersionChange(entry.lastVersion);
  }

  return () => {
    const current = activeWatchersByTenant.get(cleanTenant);
    if (!current) return;
    current.listeners.delete(onVersionChange);
    if (current.listeners.size === 0) {
      if (current.detachRtdb) {
        try { current.detachRtdb(); } catch { /* ignore */ }
      }
      if (current.unsubAuth) {
        try { current.unsubAuth(); } catch { /* ignore */ }
      }
      if (current.visHandler && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', current.visHandler);
      }
      if (current.bumpHandler && typeof window !== 'undefined') {
        window.removeEventListener('cambus-config-version-bumped', current.bumpHandler);
      }
      activeWatchersByTenant.delete(cleanTenant);
    }
  };
}
