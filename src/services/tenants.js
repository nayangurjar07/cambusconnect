// src/services/tenants.js
import {
  db,
  ownerDb,
  defaultCampusFirebaseConfig,
  isOwnerFirebaseConfigured,
  isValidCampusFirebaseConfig,
  isSameAsExistingCampusFirebase,
  isDedicatedCampusFirebaseActive,
  withIsolatedCampusFirebase,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  arrayUnion,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sanitizeTenantSlug,
  PRIMARY_TENANT_SLUG,
  getActiveTenantKey
} from '../config/firebase';
import {
  bumpTenantConfigVersion,
  DEFAULT_LEAFLET_TILE_URL,
  resolveMapProvider
} from '../utils/configVersionCache';

function requireOwnerDb() {
  if (!isOwnerFirebaseConfigured || !ownerDb) {
    throw new Error(
      'Dedicated Owner Firebase is not configured yet. Add VITE_OWNER_FIREBASE_* in .env first — existing campus Firebases are intentionally isolated.'
    );
  }
  return ownerDb;
}

function sanitizeEmailDomains(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
  return list
    .map((d) =>
      String(d || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^@+/, '')
        .split('/')[0]
        .trim()
    )
    .filter(Boolean);
}

export function getTenantAdminSummary(tenantDoc) {
  if (!tenantDoc) return { count: 0, emails: [] };
  const dir = tenantDoc.adminDirectory && typeof tenantDoc.adminDirectory === 'object' ? tenantDoc.adminDirectory : null;
  if (dir && Object.keys(dir).length > 0) {
    const activeEntries = Object.values(dir).filter(
      (a) => a && a.email && a.role !== 'revoked' && a.status !== 'Terminated'
    );
    return {
      count: activeEntries.length,
      emails: activeEntries.map((a) => String(a.email).toLowerCase())
    };
  }
  const emails = Array.isArray(tenantDoc.adminEmails)
    ? tenantDoc.adminEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
    : [];
  return { count: emails.length, emails };
}

function sanitizeCampusFirebaseInput(raw = {}) {
  return {
    apiKey: String(raw.apiKey || '').trim(),
    authDomain: String(raw.authDomain || '').trim(),
    projectId: String(raw.projectId || '').trim(),
    storageBucket: String(raw.storageBucket || '').trim(),
    messagingSenderId: String(raw.messagingSenderId || '').trim(),
    appId: String(raw.appId || '').trim(),
    measurementId: String(raw.measurementId || '').trim(),
    databaseURL: String(raw.databaseURL || '').trim()
  };
}

export const DEFAULT_SAAS_BRANDING = {
  name: String(import.meta.env.VITE_DEFAULT_TENANT_NAME || '').trim() || 'Cambus Connect',
  shortName: String(import.meta.env.VITE_DEFAULT_TENANT_SHORT_NAME || '').trim() || 'Cambus',
  logoUrl: '',
  colors: {
    primary: '#2563eb',
    secondary: '#ffffff',
    background: '#f8fafc',
    text: '#0f172a'
  }
};

export function getPrimaryEnvMetadata() {
  const slug = PRIMARY_TENANT_SLUG !== 'default' ? PRIMARY_TENANT_SLUG : 'default';
  const envDomain = String(import.meta.env.VITE_DEFAULT_TENANT_DOMAIN || '').trim().toLowerCase();
  const inferredShort =
    String(import.meta.env.VITE_DEFAULT_TENANT_SHORT_NAME || '').trim().toUpperCase() ||
    (slug !== 'default' ? slug.toUpperCase() : '') ||
    (envDomain ? envDomain.split('.')[0].slice(0, 12).toUpperCase() : '') ||
    defaultCampusFirebaseConfig.projectId.split('-')[0].toUpperCase();
  const displayName =
    String(import.meta.env.VITE_DEFAULT_TENANT_NAME || '').trim() ||
    (envDomain ? `${inferredShort} (${envDomain})` : defaultCampusFirebaseConfig.projectId);
  return {
    slug,
    shortName: inferredShort || 'CAMPUS',
    name: displayName,
    emailDomains: envDomain ? [envDomain] : [],
    defaultAdminEmail: String(import.meta.env.VITE_DEFAULT_TENANT_ADMIN_EMAIL || '').trim().toLowerCase(),
    defaultAdminName: String(import.meta.env.VITE_DEFAULT_TENANT_ADMIN_NAME || '').trim()
  };
}

const RESERVED_SLUGS = new Set([
  'www', 'app', 'portal', 'api', 'admin', 'owner', 'login', 'static', 'cdn', 'mail', 'assets', 'default'
]);

export function normalizeSlug(raw) {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function buildSubdomainUrls(slug) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug || cleanSlug === 'default') {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return { primaryUrl: origin, launchUrl: origin ? `${origin}/login` : '/login', displayHost: 'Root Campus Partition' };
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.cambusconnect.in';
  const host = typeof window !== 'undefined' ? window.location.host : 'www.cambusconnect.in';
  const subdomainsEnabled = import.meta.env.VITE_ENABLE_SUBDOMAINS === 'true';

  if (subdomainsEnabled && typeof window !== 'undefined') {
    const configuredRoot = (import.meta.env.VITE_ROOT_DOMAINS || 'cambusconnect.in')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const { protocol, hostname, port } = window.location;
    const portSuffix = port ? `:${port}` : '';

    if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
      const url = `${protocol}//${cleanSlug}.localhost${portSuffix}`;
      return { primaryUrl: url, launchUrl: `${url}/login`, displayHost: `${cleanSlug}.localhost${portSuffix}` };
    }
    if (hostname === configuredRoot || hostname.endsWith(`.${configuredRoot}`)) {
      const url = `${protocol}//${cleanSlug}.${configuredRoot}${portSuffix}`;
      return { primaryUrl: url, launchUrl: `${url}/login`, displayHost: `${cleanSlug}.${configuredRoot}` };
    }
  }

  // Zero-subdomain path & query routing (works immediately on any domain without wildcard DNS)
  return {
    primaryUrl: `${origin}/c/${encodeURIComponent(cleanSlug)}`,
    launchUrl: `${origin}/login?tenant=${encodeURIComponent(cleanSlug)}`,
    displayHost: `${host}/c/${cleanSlug}`
  };
}

export async function getTenantConfig(slug) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) return null;
  const isPrimarySlug = cleanSlug === 'default' || cleanSlug === PRIMARY_TENANT_SLUG;

  if (isOwnerFirebaseConfigured && ownerDb) {
    try {
      const targetId = cleanSlug === 'default' ? PRIMARY_TENANT_SLUG : cleanSlug;
      const snap = await getDoc(doc(ownerDb, 'tenants', targetId));
      if (snap.exists()) return { id: snap.id, ...snap.data() };
      if (isPrimarySlug && targetId !== 'default') {
        const legacySnap = await getDoc(doc(ownerDb, 'tenants', 'default'));
        if (legacySnap.exists()) return { id: targetId, ...legacySnap.data() };
      }
    } catch {
      // fall through to campus profile
    }
  }

  if (isPrimarySlug) {
    try {
      const profileSnap = await getDoc(doc(db, 'settings', 'campusProfile'));
      if (profileSnap.exists()) return { id: cleanSlug, ...profileSnap.data() };
    } catch {
      // ignore if pre-login profile requires auth
    }
    const meta = getPrimaryEnvMetadata();
    return {
      id: meta.slug,
      slug: meta.slug,
      name: meta.name,
      shortName: meta.shortName,
      emailDomains: meta.emailDomains,
      status: 'active',
      branding: {
        name: meta.name,
        shortName: meta.shortName,
        logoUrl: '',
        colors: { ...DEFAULT_SAAS_BRANDING.colors }
      }
    };
  }
  return null;
}

export async function resolveTenantByCustomDomain(hostname) {
  const cleanHost = String(hostname || '').trim().toLowerCase();
  if (!cleanHost || !isOwnerFirebaseConfigured || !ownerDb) return null;
  try {
    const q1 = query(collection(ownerDb, 'tenants'), where('customDomain', '==', cleanHost));
    const snap1 = await getDocs(q1);
    if (!snap1.empty) {
      const d = snap1.docs[0];
      return { id: d.id, ...d.data() };
    }
    const q2 = query(collection(ownerDb, 'tenants'), where('customDomains', 'array-contains', cleanHost));
    const snap2 = await getDocs(q2);
    if (!snap2.empty) {
      const d = snap2.docs[0];
      return { id: d.id, ...d.data() };
    }
  } catch {
    // ignore public query failure when list rules restrict collection scan
  }
  return null;
}

export function subscribeToTenantConfig(slug, onUpdate, onError) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) {
    onUpdate(null);
    return () => {};
  }

  const isPrimarySlug = cleanSlug === 'default' || cleanSlug === PRIMARY_TENANT_SLUG;

  if (!isPrimarySlug && (!isOwnerFirebaseConfigured || !ownerDb)) {
    onUpdate({ id: cleanSlug, exists: false });
    return () => {};
  }

  if (!isOwnerFirebaseConfigured || !ownerDb) {
    const meta = getPrimaryEnvMetadata();
    onUpdate({
      id: meta.slug,
      slug: meta.slug,
      exists: true,
      status: 'active',
      name: meta.name,
      shortName: meta.shortName,
      emailDomains: meta.emailDomains,
      branding: DEFAULT_SAAS_BRANDING
    });
    return () => {};
  }

  const targetOwnerId = cleanSlug === 'default' ? PRIMARY_TENANT_SLUG : cleanSlug;
  const ref = doc(ownerDb, 'tenants', targetOwnerId);
  return onSnapshot(
    ref,
    async (snap) => {
      if (snap.exists()) {
        onUpdate({ id: snap.id, exists: true, ...snap.data() });
        return;
      }
      if (isPrimarySlug) {
        if (targetOwnerId !== 'default') {
          try {
            const legacySnap = await getDoc(doc(ownerDb, 'tenants', 'default'));
            if (legacySnap.exists()) {
              onUpdate({ id: targetOwnerId, exists: true, ...legacySnap.data() });
              return;
            }
          } catch {
            // fallback to env primary metadata
          }
        }
        const meta = getPrimaryEnvMetadata();
        onUpdate({
          id: meta.slug,
          slug: meta.slug,
          exists: true,
          status: 'active',
          name: meta.name,
          shortName: meta.shortName,
          emailDomains: meta.emailDomains,
          firebaseConfig: defaultCampusFirebaseConfig,
          branding: {
            name: meta.name,
            shortName: meta.shortName,
            logoUrl: '',
            colors: { ...DEFAULT_SAAS_BRANDING.colors }
          }
        });
      } else {
        onUpdate({ id: cleanSlug, exists: false });
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeToAllTenants(onUpdate, onError) {
  if (!isOwnerFirebaseConfigured || !ownerDb) {
    onUpdate([]);
    return () => {};
  }
  return onSnapshot(
    collection(ownerDb, 'tenants'),
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        key: d.id,
        ...d.data()
      }));
      list.sort((a, b) => {
        if ((a.status || 'active') !== (b.status || 'active')) {
          return a.status === 'active' ? -1 : 1;
        }
        return (a.branding?.name || a.name || a.id).localeCompare(b.branding?.name || b.name || b.id);
      });
      onUpdate(list);
    },
    (err) => {
      console.error('[Tenants] Failed subscribing to tenants directory:', err);
      if (onError) onError(err);
    }
  );
}



export async function provisionTenantWithAdmin(payload, ownerEmail) {
  const controlDb = requireOwnerDb();

  const name = String(payload.name || '').trim();
  const shortName = String(payload.shortName || '').trim();
  const slug = normalizeSlug(payload.slug || shortName);
  const domainsList = sanitizeEmailDomains(payload.emailDomains || payload.domain || '');

  const primaryColor = /^#[0-9A-Fa-f]{6}$/.test(String(payload.primaryColor || '').trim())
    ? String(payload.primaryColor).trim()
    : '#2563eb';

  const adminName = String(payload.adminName || '').trim();
  const adminEmail = String(payload.adminEmail || '').trim().toLowerCase();
  const adminPassword = String(payload.adminPassword || '');
  const linkExistingAdmin = Boolean(payload.linkExistingAdmin);
  const campusFirebaseConfig = sanitizeCampusFirebaseInput(payload.firebaseConfig || {});

  if (!name || !shortName) {
    throw new Error('Institution name and short code are required.');
  }
  if (!slug || RESERVED_SLUGS.has(slug) || !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
    throw new Error('Subdomain slug must be 2–40 lowercase letters, numbers, or hyphens and cannot use reserved words.');
  }
  if (domainsList.length === 0) {
    throw new Error('At least one official institutional email domain is required.');
  }
  if (!isValidCampusFirebaseConfig(campusFirebaseConfig)) {
    throw new Error('Dedicated Firebase details (API Key, Auth Domain, Project ID, App ID) are required for each new institute.');
  }
  if (isSameAsExistingCampusFirebase(campusFirebaseConfig)) {
    throw new Error('Cannot reuse the primary default or Owner Firebase project. Provide a separate Firebase project for this institute.');
  }
  if (!adminName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    throw new Error('Valid initial Campus Admin name and email are required.');
  }
  if (!linkExistingAdmin && adminPassword.length < 8) {
    throw new Error('Admin temporary password must be at least 8 characters.');
  }

  const tenantRef = doc(controlDb, 'tenants', slug);
  const existingTenant = await getDoc(tenantRef);
  if (existingTenant.exists()) {
    throw new Error(`Subdomain "${slug}" is already registered.`);
  }

  // Provision admin user & campus profile inside the NEW institute's dedicated Firebase
  await withIsolatedCampusFirebase(campusFirebaseConfig, async ({ auth: campusAuth, db: campusDb }) => {
    if (!linkExistingAdmin) {
      try {
        await createUserWithEmailAndPassword(campusAuth, adminEmail, adminPassword);
      } catch (authErr) {
        if (authErr?.code === 'auth/email-already-in-use') {
          throw new Error(
            `Admin email "${adminEmail}" already exists in that Firebase Auth project. Check "Link existing Auth user" instead.`
          );
        }
        throw authErr;
      }
    }

    await setDoc(
      doc(campusDb, 'users', adminEmail),
      {
        name: adminName,
        email: adminEmail,
        role: 'admin',
        status: 'Active',
        tenantId: slug,
        tenantAccess: [slug],
        createdBy: String(ownerEmail || '').toLowerCase(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch((err) => {
      if (!linkExistingAdmin) {
        console.warn('[Tenants] Campus user doc bootstrap notice:', err?.message);
      }
    });

    await setDoc(
      doc(campusDb, 'settings', 'campusProfile'),
      {
        id: slug,
        slug,
        name,
        shortName,
        emailDomains: domainsList,
        branding: {
          name,
          shortName,
          logoUrl: String(payload.logoUrl || '').trim(),
          colors: {
            primary: primaryColor,
            secondary: '#ffffff',
            background: '#f8fafc',
            text: '#0f172a'
          }
        },
        brandingUpdatedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  });

  const parsedLat = Number(payload.campusLat);
  const parsedLng = Number(payload.campusLng);
  const campusCenter =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat !== 0 &&
    parsedLng !== 0 &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180
      ? { lat: parsedLat, lng: parsedLng }
      : null;

  const tenantRecord = {
    id: slug,
    slug,
    subdomain: slug,
    name,
    shortName,
    emailDomains: domainsList,
    customDomain: String(payload.customDomain || '').trim().toLowerCase(),
    customDomains: String(payload.customDomain || '').trim()
      ? [String(payload.customDomain).trim().toLowerCase()]
      : [],
    status: 'active',
    firebaseConfig: campusFirebaseConfig,
    branding: {
      name,
      shortName,
      logoUrl: String(payload.logoUrl || '').trim(),
      colors: {
        primary: primaryColor,
        secondary: '#ffffff',
        background: '#f8fafc',
        text: '#0f172a'
      }
    },
    ...(campusCenter ? { campusCenter } : {}),
    settings: {
      telemetryIntervalSec: 5,
      passLockoutMinutes: 240,
      autoVerifyBoardings: true
    },
    adminEmails: [adminEmail],
    adminDirectory: {
      [adminEmail]: {
        name: adminName,
        email: adminEmail,
        role: 'admin',
        status: 'Active'
      }
    },
    createdBy: String(ownerEmail || '').toLowerCase(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(tenantRef, tenantRecord);

  // Mirror admin record in Owner Control-Plane subcollection when permitted
  await setDoc(
    doc(controlDb, 'tenants', slug, 'admins', adminEmail),
    {
      name: adminName,
      email: adminEmail,
      role: 'admin',
      status: 'Active',
      tenantId: slug,
      createdBy: String(ownerEmail || '').toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  ).catch(() => {});

  return { tenant: tenantRecord, adminEmail };
}

/**
 * Ensures the primary configured campus Firebase (from environment config) is registered
 * inside the Owner Control-Plane `/tenants` directory so existing tenants appear dynamically.
 * Never writes into the existing campus Firebase itself.
 */
export async function ensureExistingPrimaryTenantSynced(ownerEmail = '') {
  if (!isOwnerFirebaseConfigured || !ownerDb) return false;
  if (!isValidCampusFirebaseConfig(defaultCampusFirebaseConfig)) return false;

  const snap = await getDocs(collection(ownerDb, 'tenants'));
  const primaryPid = String(defaultCampusFirebaseConfig.projectId || '').trim().toLowerCase();
  const meta = getPrimaryEnvMetadata();
  const targetSlug = meta.slug || 'default';

  let branding = {
    name: meta.name,
    shortName: meta.shortName,
    logoUrl: '',
    colors: { ...DEFAULT_SAAS_BRANDING.colors }
  };
  let emailDomains = [...meta.emailDomains];

  try {
    const profileSnap = await getDoc(doc(db, 'settings', 'campusProfile'));
    if (profileSnap.exists()) {
      const p = profileSnap.data();
      if (p.branding?.name || p.name) branding.name = p.branding?.name || p.name;
      if (p.branding?.shortName || p.shortName) branding.shortName = p.branding?.shortName || p.shortName;
      if (p.branding?.colors?.primary) branding.colors.primary = p.branding.colors.primary;
      if (Array.isArray(p.emailDomains) && p.emailDomains.length > 0) emailDomains = p.emailDomains;
    }
  } catch {
    // Primary campus rules require campus auth; env-sourced defaults remain clean
  }

  const existingMatchingDoc = snap.docs.find(
    (d) => String(d.data()?.firebaseConfig?.projectId || '').trim().toLowerCase() === primaryPid
  );
  const existingTargetDoc = snap.docs.find((d) => d.id === targetSlug);

  // Migrate legacy 'default' placeholder record to canonical primary slug (e.g. from DEFAULT_TENANT_ID)
  if (existingMatchingDoc && existingMatchingDoc.id === 'default' && targetSlug !== 'default' && !existingTargetDoc) {
    const oldData = existingMatchingDoc.data() || {};
    const isStalePlaceholderName = !oldData.name || oldData.name === defaultCampusFirebaseConfig.projectId;
    const isStaleShort = !oldData.shortName || oldData.shortName === 'CAMBUS';
    const nextName = isStalePlaceholderName ? branding.name : oldData.name;
    const nextShort = isStaleShort ? branding.shortName : oldData.shortName;
    const nextDomains =
      Array.isArray(oldData.emailDomains) && oldData.emailDomains.length > 0 ? oldData.emailDomains : emailDomains;

    await setDoc(
      doc(ownerDb, 'tenants', targetSlug),
      {
        ...oldData,
        id: targetSlug,
        slug: targetSlug,
        subdomain: targetSlug,
        name: nextName,
        shortName: nextShort,
        emailDomains: nextDomains,
        isPrimaryDefault: true,
        firebaseConfig: defaultCampusFirebaseConfig,
        branding: {
          ...(oldData.branding || {}),
          name: nextName,
          shortName: nextShort,
          colors: oldData.branding?.colors || branding.colors
        },
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );

    // Preserve any admin docs previously placed under tenants/default/admins
    try {
      const legacyAdmins = await getDocs(collection(ownerDb, 'tenants', 'default', 'admins'));
      for (const admDoc of legacyAdmins.docs) {
        await setDoc(
          doc(ownerDb, 'tenants', targetSlug, 'admins', admDoc.id),
          { ...admDoc.data(), tenantId: targetSlug, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
    } catch {
      // ignore if empty
    }

    await deleteDoc(doc(ownerDb, 'tenants', 'default')).catch(() => {});
    return true;
  }

  if (existingTargetDoc) {
    const cur = existingTargetDoc.data() || {};
    const hasNoAdmins = !Array.isArray(cur.adminEmails) || cur.adminEmails.length === 0;
    const needsSeedDefaultAdmin =
      Boolean(meta.defaultAdminEmail) && hasNoAdmins && !cur.primaryAdminSeeded;
    const needsHeal =
      cur.name === defaultCampusFirebaseConfig.projectId ||
      cur.shortName === 'CAMBUS' ||
      !Array.isArray(cur.emailDomains) ||
      cur.emailDomains.length === 0 ||
      needsSeedDefaultAdmin;

    if (!needsHeal) return false;

    const healedName =
      !cur.name || cur.name === defaultCampusFirebaseConfig.projectId ? branding.name : cur.name;
    const healedShort = !cur.shortName || cur.shortName === 'CAMBUS' ? branding.shortName : cur.shortName;
    const healedDomains =
      Array.isArray(cur.emailDomains) && cur.emailDomains.length > 0 ? cur.emailDomains : emailDomains;

    const nextAdminPatch = needsSeedDefaultAdmin
      ? {
          adminEmails: [meta.defaultAdminEmail],
          adminDirectory: {
            ...(cur.adminDirectory || {}),
            [meta.defaultAdminEmail]: {
              name: meta.defaultAdminName || `${healedShort} Admin`,
              email: meta.defaultAdminEmail,
              role: 'admin',
              status: 'Active'
            }
          },
          primaryAdminSeeded: true
        }
      : {};

    await updateDoc(doc(ownerDb, 'tenants', targetSlug), {
      name: healedName,
      shortName: healedShort,
      emailDomains: healedDomains,
      isPrimaryDefault: true,
      branding: {
        ...(cur.branding || {}),
        name: healedName,
        shortName: healedShort,
        colors: cur.branding?.colors || branding.colors
      },
      ...nextAdminPatch,
      updatedAt: serverTimestamp()
    });

    if (needsSeedDefaultAdmin) {
      await setDoc(
        doc(ownerDb, 'tenants', targetSlug, 'admins', meta.defaultAdminEmail),
        {
          name: meta.defaultAdminName || `${healedShort} Admin`,
          email: meta.defaultAdminEmail,
          role: 'admin',
          status: 'Active',
          tenantId: targetSlug,
          syncedBy: String(ownerEmail || '').toLowerCase(),
          updatedAt: serverTimestamp()
        },
        { merge: true }
      ).catch(() => {});
    }
    return true;
  }

  if (existingMatchingDoc) {
    return false;
  }

  const initialAdminEmails = meta.defaultAdminEmail ? [meta.defaultAdminEmail] : [];
  const initialAdminDir = meta.defaultAdminEmail
    ? {
        [meta.defaultAdminEmail]: {
          name: meta.defaultAdminName || `${branding.shortName} Admin`,
          email: meta.defaultAdminEmail,
          role: 'admin',
          status: 'Active'
        }
      }
    : {};

  await setDoc(
    doc(ownerDb, 'tenants', targetSlug),
    {
      id: targetSlug,
      slug: targetSlug,
      subdomain: targetSlug,
      name: branding.name,
      shortName: branding.shortName,
      emailDomains,
      customDomain: '',
      status: 'active',
      isPrimaryDefault: true,
      firebaseConfig: defaultCampusFirebaseConfig,
      branding,
      settings: {
        telemetryIntervalSec: 5,
        passLockoutMinutes: 240,
        autoVerifyBoardings: true
      },
      adminEmails: initialAdminEmails,
      adminDirectory: initialAdminDir,
      primaryAdminSeeded: Boolean(meta.defaultAdminEmail),
      createdBy: String(ownerEmail || '').toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  if (meta.defaultAdminEmail) {
    await setDoc(
      doc(ownerDb, 'tenants', targetSlug, 'admins', meta.defaultAdminEmail),
      {
        name: meta.defaultAdminName || `${branding.shortName} Admin`,
        email: meta.defaultAdminEmail,
        role: 'admin',
        status: 'Active',
        tenantId: targetSlug,
        syncedBy: String(ownerEmail || '').toLowerCase(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }

  return true;
}

export async function updateTenantConfig(slug, updates) {
  const controlDb = requireOwnerDb();
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) {
    throw new Error('Invalid campus tenant key.');
  }

  const ref = doc(controlDb, 'tenants', cleanSlug);
  const existingSnap = await getDoc(ref);
  const existingData = existingSnap.exists() ? existingSnap.data() : {};
  const isPrimaryExisting = cleanSlug === 'default' || Boolean(existingData.isPrimaryDefault);

  const cleanName = String(updates.name || '').trim();
  const cleanShortName = String(updates.shortName || '').trim();
  const primaryColor = /^#[0-9A-Fa-f]{6}$/.test(String(updates.primaryColor || '').trim())
    ? String(updates.primaryColor).trim().toLowerCase()
    : '#2563eb';
  const emailDomains = sanitizeEmailDomains(updates.emailDomains);

  const nextFb = updates.firebaseConfig ? sanitizeCampusFirebaseInput(updates.firebaseConfig) : null;
  if (
    nextFb &&
    isValidCampusFirebaseConfig(nextFb) &&
    !isPrimaryExisting &&
    isSameAsExistingCampusFirebase(nextFb)
  ) {
    throw new Error('Cannot reuse the primary default or Owner Firebase project for a separate institute.');
  }

  await updateDoc(ref, {
    ...(cleanName ? { name: cleanName } : {}),
    ...(cleanShortName ? { shortName: cleanShortName } : {}),
    ...(emailDomains.length > 0 ? { emailDomains } : {}),
    ...(nextFb && isValidCampusFirebaseConfig(nextFb) ? { firebaseConfig: nextFb } : {}),
    customDomain: String(updates.customDomain || '').trim().toLowerCase(),
    customDomains: Array.isArray(updates.customDomains)
      ? updates.customDomains.map((d) => String(d || '').trim().toLowerCase()).filter(Boolean)
      : (String(updates.customDomain || '').trim()
          ? [String(updates.customDomain).trim().toLowerCase()]
          : []),
    branding: {
      name: cleanName || cleanSlug,
      shortName: cleanShortName || cleanSlug.toUpperCase(),
      logoUrl: String(updates.logoUrl || '').trim(),
      colors: {
        primary: primaryColor,
        secondary: '#ffffff',
        background: '#f8fafc',
        text: '#0f172a'
      }
    },
    brandingUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  await bumpTenantConfigVersion(cleanSlug);
}

export async function updateTenantStatus(slug, status) {
  const controlDb = requireOwnerDb();
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) return;
  const nextStatus = status === 'suspended' ? 'suspended' : 'active';
  await updateDoc(doc(controlDb, 'tenants', cleanSlug), {
    status: nextStatus,
    updatedAt: serverTimestamp()
  });
}

export async function saveTenantSettings(tenantSlug, payload) {
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || PRIMARY_TENANT_SLUG || 'default';
  const branding = {
    name: String(payload.name || '').trim(),
    shortName: String(payload.shortName || '').trim(),
    logoUrl: String(payload.logoUrl || '').trim(),
    colors: {
      primary: /^#[0-9A-Fa-f]{6}$/.test(String(payload.primaryColor || ''))
        ? payload.primaryColor
        : '#2563eb',
      secondary: '#ffffff',
      background: '#f8fafc',
      text: '#0f172a'
    }
  };
  const mapProvider = resolveMapProvider(payload.mapProvider);
  const tileUrl = String(payload.tileUrl || '').trim() || DEFAULT_LEAFLET_TILE_URL;
  const parsedLat = Number(payload.mapLat ?? payload.mapCenter?.lat);
  const parsedLng = Number(payload.mapLng ?? payload.mapCenter?.lng);
  const hasValidCenter =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    !(parsedLat === 0 && parsedLng === 0) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;
  const mapCenter = hasValidCenter ? { lat: parsedLat, lng: parsedLng } : null;
  const rawZoom = Number(payload.defaultZoom);
  const defaultZoom = Number.isFinite(rawZoom) ? Math.min(19, Math.max(1, Math.round(rawZoom))) : 13;

  const settings = {
    telemetryIntervalSec: Math.max(1, Math.min(300, Number(payload.telemetryIntervalSec) || 5)),
    passLockoutMinutes: Math.max(1, Math.min(1440, Number(payload.passLockoutMinutes) || 240)),
    autoVerifyBoardings: Boolean(payload.autoVerifyBoardings),
    mapProvider,
    tileUrl,
    defaultZoom
  };

  // Persist to the active campus Firebase's settings/campusProfile (single campus source of truth)
  await setDoc(
    doc(db, 'settings', 'campusProfile'),
    {
      id: cleanSlug,
      slug: cleanSlug,
      name: branding.name,
      shortName: branding.shortName,
      branding,
      settings,
      mapProvider,
      tileUrl,
      defaultZoom,
      ...(mapCenter ? { mapCenter, campusCenter: mapCenter } : {}),
      brandingUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  );

  // Mirror branding & fleet parameters back to Owner Control-Plane registry when accessible
  if (isOwnerFirebaseConfigured && ownerDb) {
    const ownerTargetId = cleanSlug === 'default' ? PRIMARY_TENANT_SLUG : cleanSlug;
    await updateDoc(doc(ownerDb, 'tenants', ownerTargetId), {
      ...(branding.name ? { name: branding.name } : {}),
      ...(branding.shortName ? { shortName: branding.shortName } : {}),
      branding,
      settings,
      mapProvider,
      tileUrl,
      defaultZoom,
      ...(mapCenter ? { mapCenter, campusCenter: mapCenter } : {}),
      brandingUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    }).catch(() => {});
  }

  await bumpTenantConfigVersion(cleanSlug);
}

export { bumpTenantConfigVersion };

export function subscribeToTenantAdmins(tenantSlug, onUpdate, onError) {
  if (!isOwnerFirebaseConfigured || !ownerDb) {
    onUpdate([]);
    return () => {};
  }
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
  let subDocs = [];
  let parentData = null;

  const emitMerged = () => {
    const byEmail = new Map();

    // 1. Seed from parent tenant's adminEmails + adminDirectory
    const dir = parentData?.adminDirectory && typeof parentData.adminDirectory === 'object'
      ? parentData.adminDirectory
      : {};
    const emailList = Array.isArray(parentData?.adminEmails) ? parentData.adminEmails : [];
    emailList.forEach((rawEmail) => {
      const em = String(rawEmail || '').trim().toLowerCase();
      if (!em) return;
      const entry = dir[em] || {};
      byEmail.set(em, {
        id: em,
        name: entry.name || em.split('@')[0],
        email: em,
        role: entry.role || 'admin',
        status: entry.status || 'Active'
      });
    });
    Object.entries(dir).forEach(([rawKey, entry]) => {
      if (!entry || typeof entry !== 'object') return;
      const em = String(entry.email || rawKey || '').trim().toLowerCase();
      if (!em) return;
      byEmail.set(em, {
        id: em,
        name: entry.name || em.split('@')[0],
        email: em,
        role: entry.role || 'admin',
        status: entry.status || 'Active'
      });
    });

    // 2. Merge live subcollection documents when present
    subDocs.forEach((u) => {
      const em = String(u.email || u.id || '').trim().toLowerCase();
      if (!em) return;
      if (!['admin', 'revoked'].includes(String(u.role || '').toLowerCase())) return;
      byEmail.set(em, { ...(byEmail.get(em) || {}), ...u, id: em, email: em });
    });

    const merged = Array.from(byEmail.values());
    merged.sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
    onUpdate(merged);
  };

  const unsubParent = onSnapshot(
    doc(ownerDb, 'tenants', cleanSlug),
    (snap) => {
      parentData = snap.exists() ? snap.data() : null;
      emitMerged();
    },
    (err) => {
      if (onError) onError(err);
    }
  );

  const unsubSub = onSnapshot(
    collection(ownerDb, 'tenants', cleanSlug, 'admins'),
    (snap) => {
      subDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      emitMerged();
    },
    () => {
      // Subcollection read may not be permitted under stricter rules; parent directory still populates cleanly
    }
  );

  return () => {
    unsubParent();
    unsubSub();
  };
}

export async function establishTenantAdmin(tenantSlug, adminData, ownerEmail) {
  const controlDb = requireOwnerDb();
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
  const name = String(adminData.name || '').trim();
  const email = String(adminData.email || '').trim().toLowerCase();
  const password = String(adminData.password || '');
  const linkExisting = Boolean(adminData.linkExisting);

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Valid administrator name and email are required.');
  }
  if (!linkExisting && password.length < 8) {
    throw new Error('Temporary password must be at least 8 characters.');
  }

  const tenantSnap = await getDoc(doc(controlDb, 'tenants', cleanSlug));
  const existingData = tenantSnap.exists() ? tenantSnap.data() : {};
  const tenantFbConfig = existingData?.firebaseConfig || null;
  if (!isValidCampusFirebaseConfig(tenantFbConfig)) {
    throw new Error('This institute does not have a dedicated Firebase configuration attached yet.');
  }

  if (!linkExisting) {
    await withIsolatedCampusFirebase(tenantFbConfig, async ({ auth: campusAuth, db: campusDb }) => {
      await createUserWithEmailAndPassword(campusAuth, email, password);
      await setDoc(
        doc(campusDb, 'users', email),
        {
          name,
          email,
          role: 'admin',
          status: 'Active',
          tenantId: cleanSlug,
          tenantAccess: [cleanSlug],
          createdBy: String(ownerEmail || '').toLowerCase(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        },
        { merge: true }
      ).catch((err) => {
        console.warn('[Tenants] Campus user doc notice:', err?.message);
      });
    });
  }

  const nextDir = {
    ...(existingData.adminDirectory || {}),
    [email]: {
      name,
      email,
      role: 'admin',
      status: 'Active'
    }
  };

  await updateDoc(doc(controlDb, 'tenants', cleanSlug), {
    adminEmails: arrayUnion(email),
    adminDirectory: nextDir,
    updatedAt: serverTimestamp()
  });

  await setDoc(
    doc(controlDb, 'tenants', cleanSlug, 'admins', email),
    {
      name,
      email,
      role: 'admin',
      status: 'Active',
      tenantId: cleanSlug,
      createdBy: String(ownerEmail || '').toLowerCase(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    },
    { merge: true }
  ).catch(() => {});

  return { email, name, tenantId: cleanSlug };
}

/**
 * Authenticates once against a campus's Firebase using an existing Campus Admin
 * credential, fetches all `role === 'admin'` users from that campus's Firestore,
 * and imports them into the Owner Control-Plane `/tenants/{slug}` registry.
 */
export async function syncExistingCampusAdmins(tenantSlug, campusAdminEmail, campusAdminPassword, ownerEmail = '') {
  const controlDb = requireOwnerDb();
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
  const email = String(campusAdminEmail || '').trim().toLowerCase();
  const password = String(campusAdminPassword || '');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
    throw new Error('Enter an existing Campus Admin email and password for this institute.');
  }

  const tenantSnap = await getDoc(doc(controlDb, 'tenants', cleanSlug));
  const existingData = tenantSnap.exists() ? tenantSnap.data() : {};
  const tenantFbConfig = existingData?.firebaseConfig || null;
  if (!isValidCampusFirebaseConfig(tenantFbConfig)) {
    throw new Error('This institute does not have a Firebase configuration attached.');
  }

  const importedAdmins = await withIsolatedCampusFirebase(tenantFbConfig, async ({ auth: campusAuth, db: campusDb }) => {
    await signInWithEmailAndPassword(campusAuth, email, password);
    const snap = await getDocs(query(collection(campusDb, 'users'), where('role', '==', 'admin')));
    const list = [];
    snap.docs.forEach((d) => {
      const data = d.data();
      const admEmail = String(data.email || d.id || '').trim().toLowerCase();
      if (!admEmail) return;
      list.push({
        name: data.name || admEmail.split('@')[0],
        email: admEmail,
        role: 'admin',
        status: data.status || 'Active'
      });
    });
    return list;
  });

  if (importedAdmins.length === 0) {
    throw new Error('No admin records found in that campus Firebase /users collection.');
  }

  const nextDir = { ...(existingData.adminDirectory || {}) };
  importedAdmins.forEach((adm) => {
    nextDir[adm.email] = {
      name: adm.name,
      email: adm.email,
      role: adm.role,
      status: adm.status
    };
  });

  await updateDoc(doc(controlDb, 'tenants', cleanSlug), {
    adminEmails: arrayUnion(...importedAdmins.map((a) => a.email)),
    adminDirectory: nextDir,
    primaryAdminSeeded: true,
    updatedAt: serverTimestamp()
  });

  for (const adm of importedAdmins) {
    await setDoc(
      doc(controlDb, 'tenants', cleanSlug, 'admins', adm.email),
      {
        name: adm.name,
        email: adm.email,
        role: adm.role,
        status: adm.status,
        tenantId: cleanSlug,
        syncedBy: String(ownerEmail || '').toLowerCase(),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }

  return importedAdmins;
}

export async function setTenantAdminActive(email, active, tenantSlug = null) {
  const controlDb = requireOwnerDb();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return;

  if (tenantSlug) {
    const cleanSlug = sanitizeTenantSlug(tenantSlug);
    const tenantSnap = await getDoc(doc(controlDb, 'tenants', cleanSlug));
    const existingData = tenantSnap.exists() ? tenantSnap.data() : {};
    const curDir = { ...(existingData.adminDirectory || {}) };
    const existingEntry = curDir[cleanEmail] || { name: cleanEmail.split('@')[0], email: cleanEmail };
    curDir[cleanEmail] = {
      ...existingEntry,
      role: active ? 'admin' : 'revoked',
      status: active ? 'Active' : 'Terminated'
    };

    await updateDoc(doc(controlDb, 'tenants', cleanSlug), {
      adminDirectory: curDir,
      updatedAt: serverTimestamp()
    }).catch(() => {});

    await updateDoc(doc(controlDb, 'tenants', cleanSlug, 'admins', cleanEmail), {
      role: active ? 'admin' : 'revoked',
      status: active ? 'Active' : 'Terminated',
      updatedAt: serverTimestamp()
    }).catch(() => {});

    const tenantFbConfig = existingData?.firebaseConfig || null;
    if (isValidCampusFirebaseConfig(tenantFbConfig)) {
      await withIsolatedCampusFirebase(tenantFbConfig, async ({ db: campusDb }) => {
        await updateDoc(doc(campusDb, 'users', cleanEmail), {
          role: active ? 'admin' : 'revoked',
          status: active ? 'Active' : 'Terminated',
          updatedAt: serverTimestamp()
        });
      }).catch(() => {});
    }
  }
}

export async function fetchPlatformMetrics(tenants = []) {
  const activeAdmins = tenants.reduce((sum, t) => {
    const dirEntries =
      t.adminDirectory && typeof t.adminDirectory === 'object' ? Object.values(t.adminDirectory) : [];
    if (dirEntries.length > 0) {
      return (
        sum +
        dirEntries.filter((a) => a && a.role !== 'revoked' && a.status !== 'Terminated').length
      );
    }
    return sum + (Array.isArray(t.adminEmails) ? t.adminEmails.length : 0);
  }, 0);

  return {
    totalTenants: tenants.length,
    activeTenants: tenants.filter((t) => (t.status || 'active') === 'active').length,
    activeAdmins,
    totalBuses: 0,
    totalStudents: 0,
    todayBoardings: 0
  };
}
