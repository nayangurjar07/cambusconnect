// src/services/googleMaps.js
// Modular client service communicating exclusively with backend /api/maps-config
import { auth } from '../config/firebase';

let cachedKey = null;
let loadPromise = null;

/**
 * Fetches the Google Maps API key strictly from backend (/api/maps-config)
 * Never stores API keys in browser localStorage.
 */
export async function fetchBackendMapsKey() {
  if (cachedKey) return cachedKey;

  try {
    const res = await fetch('/api/maps-config', { cache: 'no-store' });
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
 * Updates or resets the Google Maps API key on the backend.
 * Requires authenticated Platform Owner Bearer token.
 */
export async function updateBackendMapsKey(newKey) {
  if (!auth.currentUser) {
    throw new Error('Authentication required');
  }

  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch('/api/maps-config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${idToken}`
    },
    body: JSON.stringify({ apiKey: newKey })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Server rejected key update (${res.status})`);
  }

  cachedKey = newKey || null;
  if (typeof window !== 'undefined') {
    localStorage.removeItem('custom_maps_key');
  }
  return true;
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
