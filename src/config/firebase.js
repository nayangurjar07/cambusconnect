// src/config/firebase.js
import { initializeApp, getApps, getApp, deleteApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  writeBatch,
  startAfter,
  startAt,
  getCountFromServer,
  runTransaction
} from 'firebase/firestore';
import {
  getDatabase,
  ref as rtdbRef,
  onValue as rtdbOnValue,
  off as rtdbOff,
  get as rtdbGet,
  set as rtdbSet,
  update as rtdbUpdate,
  serverTimestamp as rtdbServerTimestamp
} from 'firebase/database';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
};

// Dedicated Control-Plane Firebase for Platform Owner (/owner/* & /tenants registry).
// Remains null until VITE_OWNER_FIREBASE_* env vars are provided — never falls back to default campus Firebase.
export const ownerFirebaseConfig = {
  apiKey: (import.meta.env.VITE_OWNER_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_OWNER_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_OWNER_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_OWNER_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_OWNER_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_OWNER_FIREBASE_APP_ID || '').trim(),
  measurementId: (import.meta.env.VITE_OWNER_FIREBASE_MEASUREMENT_ID || '').trim(),
  databaseURL: (import.meta.env.VITE_OWNER_FIREBASE_DATABASE_URL || '').trim(),
};

export const isOwnerFirebaseConfigured = Boolean(
  ownerFirebaseConfig.apiKey &&
  ownerFirebaseConfig.projectId &&
  ownerFirebaseConfig.projectId !== firebaseConfig.projectId
);

export const defaultCampusFirebaseConfig = {
  apiKey: (firebaseConfig.apiKey || '').trim(),
  authDomain: (firebaseConfig.authDomain || '').trim(),
  projectId: (firebaseConfig.projectId || '').trim(),
  storageBucket: (firebaseConfig.storageBucket || '').trim(),
  messagingSenderId: (firebaseConfig.messagingSenderId || '').trim(),
  appId: (firebaseConfig.appId || '').trim(),
  measurementId: (firebaseConfig.measurementId || '').trim(),
  databaseURL: (firebaseConfig.databaseURL || '').trim(),
};

function initFirestoreInstance(targetApp, { multiTab = true } = {}) {
  const localCache =
    multiTab && typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
      ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      : memoryLocalCache();
  try {
    return initializeFirestore(targetApp, { localCache });
  } catch {
    return getFirestore(targetApp);
  }
}

function initRtdbInstance(targetApp, cfg) {
  const url = String(cfg?.databaseURL || targetApp?.options?.databaseURL || '').trim();
  if (!url) return null;
  try {
    return getDatabase(targetApp, url);
  } catch {
    try {
      return getDatabase(targetApp);
    } catch {
      return null;
    }
  }
}

export let app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
export let auth = getAuth(app);
export let db = initFirestoreInstance(app);
export let rtdb = initRtdbInstance(app, firebaseConfig);

export let ownerApp = null;
export let ownerAuth = null;
export let ownerDb = null;

if (isOwnerFirebaseConfigured) {
  ownerApp =
    getApps().find((a) => a.name === 'OwnerControlPlane') ||
    initializeApp(ownerFirebaseConfig, 'OwnerControlPlane');
  ownerAuth = getAuth(ownerApp);
  ownerDb = initFirestoreInstance(ownerApp);
}

export function isValidCampusFirebaseConfig(cfg) {
  return Boolean(
    cfg &&
    typeof cfg === 'object' &&
    String(cfg.apiKey || '').trim() &&
    String(cfg.authDomain || '').trim() &&
    String(cfg.projectId || '').trim() &&
    String(cfg.appId || '').trim()
  );
}

export function isSameAsExistingCampusFirebase(cfg) {
  if (!cfg) return false;
  const pid = String(cfg.projectId || '').trim().toLowerCase();
  const key = String(cfg.apiKey || '').trim();
  const defaultPid = String(firebaseConfig.projectId || '').trim().toLowerCase();
  const defaultKey = String(firebaseConfig.apiKey || '').trim();
  const ownerPid = String(ownerFirebaseConfig.projectId || '').trim().toLowerCase();
  const ownerKey = String(ownerFirebaseConfig.apiKey || '').trim();

  if (defaultPid && pid === defaultPid) return true;
  if (defaultKey && key === defaultKey) return true;
  if (ownerPid && pid === ownerPid) return true;
  if (ownerKey && key === ownerKey) return true;
  return false;
}

// =========================================================================
// MULTI-TENANT PARTITIONING & SUBDOMAIN RESOLUTION
// =========================================================================
const RESERVED_SUBDOMAINS = new Set([
  'www', 'app', 'portal', 'api', 'admin', 'owner', 'login', 'static', 'cdn', 'mail', 'assets'
]);
const TENANT_SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

export function sanitizeTenantSlug(raw) {
  const val = String(raw || '').trim().toLowerCase();
  if (!val || val === 'default') return 'default';
  if (!TENANT_SLUG_REGEX.test(val)) return null;
  return val;
}

export const PRIMARY_TENANT_SLUG =
  sanitizeTenantSlug(import.meta.env.VITE_DEFAULT_TENANT_ID) || 'default';

export function resolveTenantSubdomain() {
  if (typeof window === 'undefined') {
    return { slug: null, source: 'ssr' };
  }

  // 1. Query override (?tenant=<slug>) for local dev, Vercel preview, or APK deep-links
  try {
    const params = new URLSearchParams(window.location.search);
    const paramTenant = params.get('tenant');
    if (paramTenant) {
      const normalized = sanitizeTenantSlug(paramTenant);
      if (normalized && normalized !== 'default') {
        return { slug: normalized, source: 'query' };
      }
      if (paramTenant.toLowerCase() === 'default') {
        return { slug: 'default', source: 'query' };
      }
    }
  } catch {
    // ignore malformed URL search params
  }

  // 2. Path-based campus routing (/c/<slug> or /c/<slug>/login) — works without subdomains
  try {
    const pathMatch = String(window.location.pathname || '').match(/^\/c\/([a-z0-9-]+)(?:\/|$)/i);
    if (pathMatch && pathMatch[1]) {
      const cleanPathSlug = sanitizeTenantSlug(pathMatch[1]);
      if (cleanPathSlug && !RESERVED_SUBDOMAINS.has(cleanPathSlug)) {
        return { slug: cleanPathSlug, source: 'query' };
      }
    }
  } catch {
    // ignore malformed pathname
  }

  // 2. Hostname subdomain parsing (<slug>.cambusconnect.in, <slug>.localhost, custom configured domains)
  const hostname = (window.location.hostname || '').toLowerCase();
  if (!hostname || hostname === 'appassets.androidplatform.net' || hostname === '127.0.0.1') {
    return { slug: null, source: 'root' };
  }

  if (hostname.endsWith('.localhost')) {
    const sub = hostname.slice(0, -'.localhost'.length).split('.').pop();
    const clean = sanitizeTenantSlug(sub);
    if (clean && !RESERVED_SUBDOMAINS.has(clean)) {
      return { slug: clean, source: 'subdomain' };
    }
  }

  const configuredRootDomains = (
    import.meta.env.VITE_ROOT_DOMAINS || 'cambusconnect.in'
  )
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

  for (const rootDomain of configuredRootDomains) {
    if (hostname === rootDomain || hostname === `www.${rootDomain}`) {
      return { slug: null, source: 'root' };
    }
    if (hostname.endsWith(`.${rootDomain}`)) {
      const sub = hostname.slice(0, -(rootDomain.length + 1));
      if (sub && !sub.includes('.')) {
        const clean = sanitizeTenantSlug(sub);
        if (clean && !RESERVED_SUBDOMAINS.has(clean)) {
          return { slug: clean, source: 'subdomain' };
        }
      }
    }
  }

  if (
    hostname !== 'localhost' &&
    !hostname.endsWith('.localhost') &&
    !hostname.endsWith('.vercel.app') &&
    !hostname.endsWith('.web.app') &&
    !hostname.endsWith('.firebaseapp.com')
  ) {
    return { slug: null, source: 'custom_domain', customDomainHost: hostname };
  }

  return { slug: null, source: 'root' };
}

let currentActiveTenantKey = (() => {
  const detected = resolveTenantSubdomain();
  if (detected.slug) {
    return detected.slug === 'default' && PRIMARY_TENANT_SLUG !== 'default'
      ? PRIMARY_TENANT_SLUG
      : detected.slug;
  }
  if (typeof window !== 'undefined') {
    const saved = sanitizeTenantSlug(localStorage.getItem('activeTenantKey'));
    if (saved) {
      return saved === 'default' && PRIMARY_TENANT_SLUG !== 'default'
        ? PRIMARY_TENANT_SLUG
        : saved;
    }
  }
  return PRIMARY_TENANT_SLUG;
})();

export function setActiveTenantKey(tenantKey) {
  const clean = sanitizeTenantSlug(tenantKey) || 'default';
  currentActiveTenantKey = clean;
  if (typeof window !== 'undefined') {
    localStorage.setItem('activeTenantKey', clean);
  }
  return clean;
}

export function getActiveTenantKey() {
  return currentActiveTenantKey || 'default';
}

export function isDedicatedCampusFirebaseActive() {
  return isDedicatedCampusFirebase;
}

export function isSameCampusTenant(tenantA, tenantB) {
  const a = sanitizeTenantSlug(tenantA) || 'default';
  const b = sanitizeTenantSlug(tenantB) || 'default';
  if (a === b) return true;
  if (!isDedicatedCampusFirebase) {
    return ['default', PRIMARY_TENANT_SLUG].includes(a) && ['default', PRIMARY_TENANT_SLUG].includes(b);
  }
  return false;
}

export function getCampusFirebaseVersion() {
  return campusFirebaseVersion;
}

export function subscribeCampusFirebaseChange(listener) {
  campusSwitchListeners.add(listener);
  return () => campusSwitchListeners.delete(listener);
}

/**
 * Returns a tenant-scoped Firestore CollectionReference.
 * Dedicated campus Firebase projects (including the primary campus Firebase) store
 * operational data directly in root collections (`buses`, `routes`, `students`, etc.).
 */
export function tenantCollection(colName, explicitTenantKey = null) {
  const key = sanitizeTenantSlug(explicitTenantKey ?? currentActiveTenantKey) || 'default';
  const isPrimaryProject =
    String(activeCampusFirebaseConfig?.projectId || '') === String(firebaseConfig.projectId || '');
  const usesRootStorage =
    key === 'default' ||
    key === PRIMARY_TENANT_SLUG ||
    isDedicatedCampusFirebase ||
    (isPrimaryProject && (!explicitTenantKey || key === currentActiveTenantKey));
  if (usesRootStorage) {
    return collection(db, colName);
  }
  return collection(db, 'tenants', key, colName);
}

/**
 * Returns a tenant-scoped Firestore DocumentReference.
 */
export function tenantDoc(colName, docId, explicitTenantKey = null) {
  const key = sanitizeTenantSlug(explicitTenantKey ?? currentActiveTenantKey) || 'default';
  const isPrimaryProject =
    String(activeCampusFirebaseConfig?.projectId || '') === String(firebaseConfig.projectId || '');
  const usesRootStorage =
    key === 'default' ||
    key === PRIMARY_TENANT_SLUG ||
    isDedicatedCampusFirebase ||
    (isPrimaryProject && (!explicitTenantKey || key === currentActiveTenantKey));
  if (usesRootStorage) {
    return doc(db, colName, docId);
  }
  return doc(db, 'tenants', key, colName, docId);
}

let activeCampusFirebaseConfig = firebaseConfig;
let isDedicatedCampusFirebase = false;
let campusFirebaseVersion = 0;
const campusSwitchListeners = new Set();

export function getActiveTenant() {
  return {
    id: currentActiveTenantKey,
    firebaseConfig: activeCampusFirebaseConfig,
    isDedicated: isDedicatedCampusFirebase
  };
}

export async function switchTenant(tenantKey, customFirebaseConfig = null) {
  const clean = setActiveTenantKey(tenantKey);
  let changed = false;

  const isSeparateProject =
    isValidCampusFirebaseConfig(customFirebaseConfig) &&
    String(customFirebaseConfig.projectId || '').trim() !== String(firebaseConfig.projectId || '').trim();

  if (clean && clean !== 'default' && isSeparateProject) {
    const appName = `Campus_${clean}`;
    const nextProjectId = String(customFirebaseConfig.projectId || '').trim();
    const nextApiKey = String(customFirebaseConfig.apiKey || '').trim();
    const prevProjectId = String(activeCampusFirebaseConfig?.projectId || '').trim();
    const prevApiKey = String(activeCampusFirebaseConfig?.apiKey || '').trim();

    let existingApp = getApps().find((a) => a.name === appName);
    if (
      existingApp &&
      (String(existingApp.options?.projectId || '').trim() !== nextProjectId ||
        String(existingApp.options?.apiKey || '').trim() !== nextApiKey)
    ) {
      await deleteApp(existingApp).catch(() => {});
      existingApp = null;
    }

    const campusApp = existingApp || initializeApp(customFirebaseConfig, appName);
    app = campusApp;
    auth = getAuth(campusApp);
    db = initFirestoreInstance(campusApp);
    rtdb = initRtdbInstance(campusApp, customFirebaseConfig);
    activeCampusFirebaseConfig = customFirebaseConfig;
    isDedicatedCampusFirebase = true;
    changed = nextProjectId !== prevProjectId || nextApiKey !== prevApiKey;
  } else if (clean === 'default' || clean === PRIMARY_TENANT_SLUG || !isSeparateProject) {
    const prevDedicated = isDedicatedCampusFirebase;
    const defaultApp = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
    app = defaultApp;
    auth = getAuth(defaultApp);
    db = initFirestoreInstance(defaultApp);
    rtdb = initRtdbInstance(defaultApp, firebaseConfig);
    activeCampusFirebaseConfig = firebaseConfig;
    isDedicatedCampusFirebase = false;
    changed = prevDedicated;
  }

  if (changed) {
    campusFirebaseVersion += 1;
    campusSwitchListeners.forEach((cb) => {
      try { cb(campusFirebaseVersion, clean); } catch { /* ignore */ }
    });
  }
  return clean;
}

/**
 * Runs a callback with a temporary isolated Firebase App + Auth + Firestore instance
 * for a specific institute's Firebase config, then cleans up the app instance.
 */
export async function withIsolatedCampusFirebase(targetFirebaseConfig, fn) {
  const cfg = isValidCampusFirebaseConfig(targetFirebaseConfig) ? targetFirebaseConfig : null;
  if (!cfg) {
    throw new Error('Valid dedicated Firebase configuration is required for this campus.');
  }
  const isolatedName = `IsolatedCampus_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const isolatedApp = initializeApp(cfg, isolatedName);
  try {
    return await fn({
      app: isolatedApp,
      auth: getAuth(isolatedApp),
      db: initFirestoreInstance(isolatedApp, { multiTab: false })
    });
  } finally {
    await deleteApp(isolatedApp);
  }
}

/**
 * Creates a user in Firebase Auth using a secondary app instance.
 * Prevents signing out the currently authenticated Owner or Admin.
 * Pass `targetFirebaseConfig` to create the user in a dedicated institute Firebase.
 */
export async function createSecondaryAuthUser(email, password, targetFirebaseConfig = null) {
  const targetCfg = isValidCampusFirebaseConfig(targetFirebaseConfig) ? targetFirebaseConfig : firebaseConfig;
  const secondaryAppName = `SecondaryApp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(targetCfg, secondaryAppName);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    return userCredential.user;
  } finally {
    await deleteApp(secondaryApp);
  }
}

export {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  writeBatch,
  startAfter,
  startAt,
  getCountFromServer,
  runTransaction,
  rtdbRef,
  rtdbOnValue,
  rtdbOff,
  rtdbGet,
  rtdbSet,
  rtdbUpdate,
  rtdbServerTimestamp
};
