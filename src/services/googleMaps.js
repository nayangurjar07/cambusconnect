// src/services/googleMaps.js
// Modular client service communicating with authenticated backend /api/maps-config
// Note: Default UI uses Leaflet + OpenStreetMap/CARTO tiles ($0 map cost).
// Google Maps config is fetched/cached ONLY if loadGoogleMaps() is explicitly invoked.
import { auth, getActiveTenantKey } from '../config/firebase';

const MAPS_CONFIG_TTL_MS = 30 * 60 * 1000; // 30 minutes
let cachedKey = null;
let loadPromise = null;

function getSessionCacheKey(tenantKey) {
  return `cambus_maps_cfg_v1_${tenantKey || 'default'}`;
}

function readCachedMapsKey(tenantKey) {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(getSessionCacheKey(tenantKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.apiKey && parsed?.expiresAt && Date.now() < parsed.expiresAt) {
      return parsed.apiKey;
    }
    window.sessionStorage.removeItem(getSessionCacheKey(tenantKey));
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedMapsKey(tenantKey, apiKey) {
  if (typeof window === 'undefined' || !window.sessionStorage || !apiKey) return;
  try {
    window.sessionStorage.setItem(
      getSessionCacheKey(tenantKey),
      JSON.stringify({ apiKey, expiresAt: Date.now() + MAPS_CONFIG_TTL_MS })
    );
  } catch {
    // ignore quota errors
  }
}

// Fetches the Google Maps JS key via authenticated /api/maps-config first,
// falling back to configured VITE_GOOGLE_MAPS_API_KEY if /api/maps-config is unavailable.
// Cached in sessionStorage for 30 minutes to eliminate repeat backend fetches.
export async function fetchBackendMapsKey() {
  if (cachedKey) return cachedKey;

  const tenantKey = getActiveTenantKey();
  const sessionHit = readCachedMapsKey(tenantKey);
  if (sessionHit) {
    cachedKey = sessionHit;
    return cachedKey;
  }

  try {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(`/api/maps-config?tenant=${encodeURIComponent(tenantKey)}`, {
        cache: 'no-store',
        headers: {
          'Authorization': `Bearer ${idToken}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.apiKey) {
          cachedKey = data.apiKey;
          writeCachedMapsKey(tenantKey, cachedKey);
          return cachedKey;
        }
      }
    }
  } catch (err) {
    console.warn('[GoogleMaps] Backend key fetch failed:', err);
  }

  const envKey = String(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (envKey) {
    cachedKey = envKey;
    writeCachedMapsKey(tenantKey, cachedKey);
    return cachedKey;
  }

  return null;
}

/**
 * Ensures Google Maps JavaScript API is loaded via backend-supplied key.
 * Resets loadPromise cleanly in .catch() on transient network failure so callers can retry.
 */
export function loadGoogleMaps() {
  if (typeof window !== 'undefined' && window.google && window.google.maps) {
    return Promise.resolve(window.google.maps);
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = Promise.resolve()
    .then(async () => {
      if (typeof window === 'undefined') {
        throw new Error('Window is not available');
      }

      if (window.google && window.google.maps) {
        return window.google.maps;
      }

      const key = await fetchBackendMapsKey();
      if (!key) {
        throw new Error('Google Maps key not configured on backend server');
      }

      return await new Promise((resolve, reject) => {
        const existingCallback = window.initMap;
        window.initMap = function () {
          if (typeof existingCallback === 'function') {
            try {
              existingCallback();
            } catch (e) {
              console.warn('Previous initMap error:', e);
            }
          }
          window.__googleMapsReady = true;
          if (window.google && window.google.maps) {
            resolve(window.google.maps);
          }
        };

        let script = document.querySelector('script[data-gmaps="true"]');
        if (!script) {
          script = document.createElement('script');
          script.setAttribute('data-gmaps', 'true');
          script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&callback=initMap&libraries=geometry&loading=async`;
          script.async = true;
          script.defer = true;
          script.onerror = (err) => {
            reject(err || new Error('Failed to load Google Maps SDK'));
          };
          document.head.appendChild(script);
        } else {
          const checkInterval = setInterval(() => {
            if (window.google && window.google.maps) {
              clearInterval(checkInterval);
              clearTimeout(timeoutId);
              resolve(window.google.maps);
            }
          }, 100);

          const timeoutId = setTimeout(() => {
            clearInterval(checkInterval);
            if (window.google && window.google.maps) {
              resolve(window.google.maps);
            } else {
              reject(new Error('Timeout waiting for Google Maps SDK'));
            }
          }, 10000);
        }
      });
    })
    .catch((err) => {
      loadPromise = null;
      throw err;
    });

  return loadPromise;
}
