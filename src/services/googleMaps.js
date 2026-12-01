// src/services/googleMaps.js
// Modular client service communicating with authenticated backend /api/maps-config
import { auth, getActiveTenantKey } from '../config/firebase';

let cachedKey = null;
let loadPromise = null;

/**
 * Fetches the Google Maps JS key for authenticated map views only.
 * Never exposed in Owner or Admin settings panels.
 */
export async function fetchBackendMapsKey() {
  if (cachedKey) return cachedKey;

  try {
    const currentUser = auth?.currentUser;
    if (!currentUser) return null;
    const idToken = await currentUser.getIdToken();
    const tenantKey = getActiveTenantKey();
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
        return cachedKey;
      }
    }
  } catch (err) {
    console.warn('[GoogleMaps] Backend key fetch failed:', err);
  }

  return null;
}

/**
 * Ensures Google Maps JavaScript API is loaded via backend-supplied key.
 * Resolves with `window.google.maps`.
 */
export function loadGoogleMaps() {
  if (typeof window !== 'undefined' && window.google && window.google.maps) {
    return Promise.resolve(window.google.maps);
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = new Promise(async (resolve, reject) => {
    if (typeof window === 'undefined') {
      return reject(new Error('Window is not available'));
    }

    if (window.google && window.google.maps) {
      return resolve(window.google.maps);
    }

    const key = await fetchBackendMapsKey();
    if (!key) {
      loadPromise = null;
      return reject(new Error('Google Maps key not configured on backend server'));
    }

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
        loadPromise = null;
        console.error('Failed to load Google Maps SDK:', err);
        reject(err);
      };
      document.head.appendChild(script);
    } else {
      const checkInterval = setInterval(() => {
        if (window.google && window.google.maps) {
          clearInterval(checkInterval);
          resolve(window.google.maps);
        }
      }, 100);

      setTimeout(() => {
        clearInterval(checkInterval);
        if (window.google && window.google.maps) {
          resolve(window.google.maps);
        } else {
          loadPromise = null;
          reject(new Error('Timeout waiting for Google Maps SDK'));
        }
      }, 10000);
    }
  });

  return loadPromise;
}
