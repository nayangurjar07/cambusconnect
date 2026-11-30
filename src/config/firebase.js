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
  enableIndexedDbPersistence,
  runTransaction
} from 'firebase/firestore';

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

export let app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export let auth = getAuth(app);
export let db = getFirestore(app);

// Enable offline persistence cleanly
if (typeof window !== 'undefined') {
  enableIndexedDbPersistence(db).catch((err) => {
    if (err.code === 'failed-precondition') {
      console.warn('Multiple tabs open, persistence can only be enabled in one tab at a time.');
    } else if (err.code === 'unimplemented') {
      console.warn('The current browser does not support all of the features required to enable persistence');
    }
  });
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

  return { slug: null, source: 'root' };
}

let currentActiveTenantKey = (() => {
  const detected = resolveTenantSubdomain();
  if (detected.slug) return detected.slug;
  if (typeof window !== 'undefined') {
    const saved = sanitizeTenantSlug(localStorage.getItem('activeTenantKey'));
    if (saved) return saved;
  }
  const envDefault = sanitizeTenantSlug(import.meta.env.VITE_DEFAULT_TENANT_ID);
  return envDefault || 'default';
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

/**
 * Returns a tenant-scoped Firestore CollectionReference.
 * - Legacy root 'default' partition uses top-level collections (`buses`, `students`, etc.)
 * - Provisioned campus subdomains use `/tenants/{tenantKey}/{colName}`
 */
export function tenantCollection(colName, explicitTenantKey = null) {
  const key = sanitizeTenantSlug(explicitTenantKey ?? currentActiveTenantKey) || 'default';
  if (key !== 'default') {
    return collection(db, 'tenants', key, colName);
  }
  return collection(db, colName);
}

/**
 * Returns a tenant-scoped Firestore DocumentReference.
 */
export function tenantDoc(colName, docId, explicitTenantKey = null) {
  const key = sanitizeTenantSlug(explicitTenantKey ?? currentActiveTenantKey) || 'default';
  if (key !== 'default') {
    return doc(db, 'tenants', key, colName, docId);
  }
  return doc(db, colName, docId);
}

export function getActiveTenant() {
  return { id: currentActiveTenantKey, firebaseConfig };
}

export async function switchTenant(tenantKey) {
  return setActiveTenantKey(tenantKey);
}

/**
 * Creates a user in Firebase Auth using a secondary app instance.
 * Prevents signing out the currently authenticated Owner or Admin.
 */
export async function createSecondaryAuthUser(email, password) {
  const secondaryAppName = `SecondaryApp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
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
  enableIndexedDbPersistence,
  runTransaction
};
