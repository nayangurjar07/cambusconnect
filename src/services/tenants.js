// src/services/tenants.js
import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  getCountFromServer,
  writeBatch,
  arrayUnion,
  createSecondaryAuthUser,
  sanitizeTenantSlug
} from '../config/firebase';

export const DEFAULT_SAAS_BRANDING = {
  name: 'Cambus Connect',
  shortName: 'Cambus',
  logoUrl: '',
  colors: {
    primary: '#2563eb',
    secondary: '#ffffff',
    background: '#f8fafc',
    text: '#0f172a'
  }
};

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
    return { primaryUrl: origin, launchUrl: origin ? `${origin}/login` : '/login', displayHost: 'Root SaaS Partition' };
  }

  const configuredRoot = (import.meta.env.VITE_ROOT_DOMAINS || 'cambusconnect.in')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (typeof window === 'undefined') {
    return {
      primaryUrl: `https://${cleanSlug}.${configuredRoot}`,
      launchUrl: `https://${cleanSlug}.${configuredRoot}/login`,
      displayHost: `${cleanSlug}.${configuredRoot}`
    };
  }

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

  // Fallback for preview deployments or Android WebView: ?tenant=<slug> works immediately
  const origin = window.location.origin;
  return {
    primaryUrl: `https://${cleanSlug}.${configuredRoot}`,
    launchUrl: `${origin}/login?tenant=${encodeURIComponent(cleanSlug)}`,
    displayHost: `${cleanSlug}.${configuredRoot}`
  };
}

export async function getTenantConfig(slug) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) return null;
  if (cleanSlug === 'default') {
    try {
      const snap = await getDoc(doc(db, 'tenants', 'default'));
      if (snap.exists()) return { id: 'default', ...snap.data() };
      const profileSnap = await getDoc(doc(db, 'settings', 'campusProfile'));
      if (profileSnap.exists()) return { id: 'default', ...profileSnap.data() };
    } catch {
      // ignore if pre-login default profile unavailable
    }
    return null;
  }
  const snap = await getDoc(doc(db, 'tenants', cleanSlug));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export function subscribeToTenantConfig(slug, onUpdate, onError) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug) {
    onUpdate(null);
    return () => {};
  }

  const ref = cleanSlug === 'default' ? doc(db, 'tenants', 'default') : doc(db, 'tenants', cleanSlug);
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onUpdate({ id: snap.id, exists: true, ...snap.data() });
      } else if (cleanSlug === 'default') {
        onUpdate({ id: 'default', exists: false, status: 'active', branding: DEFAULT_SAAS_BRANDING });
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
  return onSnapshot(
    collection(db, 'tenants'),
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

/**
 * Ensures legacy root documents without a `tenantId` property are safely tagged `'default'`
 * before a second tenant is provisioned so tenant isolation rules stay strict and compatible.
 */
async function ensureLegacyDefaultTenantTagged() {
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    const untagged = usersSnap.docs.filter((d) => !d.data()?.tenantId);
    if (untagged.length === 0) return;

    const batchSize = 400;
    for (let i = 0; i < untagged.length; i += batchSize) {
      const batch = writeBatch(db);
      untagged.slice(i, i + batchSize).forEach((d) => {
        batch.update(d.ref, { tenantId: 'default' });
      });
      await batch.commit();
    }
  } catch (err) {
    console.warn('[Tenants] Legacy tag sync skipped:', err.message);
  }
}

export async function provisionTenantWithAdmin(payload, ownerEmail) {
  const name = String(payload.name || '').trim();
  const shortName = String(payload.shortName || '').trim();
  const slug = normalizeSlug(payload.slug || shortName);
  const domainsList = String(payload.emailDomains || payload.domain || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
    .filter(Boolean);

  const primaryColor = /^#[0-9A-Fa-f]{6}$/.test(String(payload.primaryColor || '').trim())
    ? String(payload.primaryColor).trim()
    : '#2563eb';

  const adminName = String(payload.adminName || '').trim();
  const adminEmail = String(payload.adminEmail || '').trim().toLowerCase();
  const adminPassword = String(payload.adminPassword || '');
  const linkExistingAdmin = Boolean(payload.linkExistingAdmin);

  if (!name || !shortName) {
    throw new Error('Institution name and short code are required.');
  }
  if (!slug || RESERVED_SLUGS.has(slug) || !/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)) {
    throw new Error('Subdomain slug must be 2–40 lowercase letters, numbers, or hyphens and cannot use reserved words.');
  }
  if (domainsList.length === 0) {
    throw new Error('At least one official institutional email domain is required.');
  }
  if (!adminName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    throw new Error('Valid initial Campus Admin name and email are required.');
  }
  if (!linkExistingAdmin && adminPassword.length < 8) {
    throw new Error('Admin temporary password must be at least 8 characters.');
  }

  const tenantRef = doc(db, 'tenants', slug);
  const existingTenant = await getDoc(tenantRef);
  if (existingTenant.exists()) {
    throw new Error(`Subdomain "${slug}" is already registered.`);
  }

  await ensureLegacyDefaultTenantTagged();

  if (!linkExistingAdmin) {
    await createSecondaryAuthUser(adminEmail, adminPassword);
  } else {
    const existingProfile = await getDoc(doc(db, 'users', adminEmail));
    if (existingProfile.exists() && ['owner', 'superadmin'].includes((existingProfile.data()?.role || '').toLowerCase())) {
      throw new Error('Cannot reassign a Platform Owner account as a single-campus admin.');
    }
  }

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
    status: 'active',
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
    createdBy: String(ownerEmail || '').toLowerCase(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(tenantRef, tenantRecord);

  await setDoc(
    doc(db, 'users', adminEmail),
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
  );

  return { tenant: tenantRecord, adminEmail };
}

export async function updateTenantConfig(slug, updates) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug || cleanSlug === 'default') {
    throw new Error('Invalid campus tenant key.');
  }

  const ref = doc(db, 'tenants', cleanSlug);
  const cleanName = String(updates.name || '').trim();
  const cleanShortName = String(updates.shortName || '').trim();
  const primaryColor = /^#[0-9A-Fa-f]{6}$/.test(String(updates.primaryColor || '').trim())
    ? String(updates.primaryColor).trim()
    : '#2563eb';
  const emailDomains = Array.isArray(updates.emailDomains)
    ? updates.emailDomains
    : String(updates.emailDomains || '')
        .split(',')
        .map((d) => d.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean);

  await updateDoc(ref, {
    ...(cleanName ? { name: cleanName } : {}),
    ...(cleanShortName ? { shortName: cleanShortName } : {}),
    ...(emailDomains.length > 0 ? { emailDomains } : {}),
    customDomain: String(updates.customDomain || '').trim().toLowerCase(),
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
    updatedAt: serverTimestamp()
  });
}

export async function updateTenantStatus(slug, status) {
  const cleanSlug = sanitizeTenantSlug(slug);
  if (!cleanSlug || cleanSlug === 'default') return;
  const nextStatus = status === 'suspended' ? 'suspended' : 'active';
  await updateDoc(doc(db, 'tenants', cleanSlug), {
    status: nextStatus,
    updatedAt: serverTimestamp()
  });
}

export async function saveTenantSettings(tenantSlug, payload) {
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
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
  const settings = {
    telemetryIntervalSec: Math.max(1, Math.min(300, Number(payload.telemetryIntervalSec) || 5)),
    passLockoutMinutes: Math.max(1, Math.min(1440, Number(payload.passLockoutMinutes) || 240)),
    autoVerifyBoardings: Boolean(payload.autoVerifyBoardings)
  };

  if (cleanSlug === 'default') {
    await setDoc(
      doc(db, 'tenants', 'default'),
      { id: 'default', slug: 'default', status: 'active', branding, settings, updatedAt: serverTimestamp() },
      { merge: true }
    );
  } else {
    await updateDoc(doc(db, 'tenants', cleanSlug), {
      name: branding.name,
      shortName: branding.shortName,
      branding,
      settings,
      updatedAt: serverTimestamp()
    });
  }
}

export function subscribeToTenantAdmins(tenantSlug, onUpdate, onError) {
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
  const q = query(collection(db, 'users'), where('tenantId', '==', cleanSlug));
  return onSnapshot(
    q,
    (snap) => {
      const admins = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((u) => ['admin', 'revoked'].includes(String(u.role || '').toLowerCase()));
      admins.sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
      onUpdate(admins);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function establishTenantAdmin(tenantSlug, adminData, ownerEmail) {
  const cleanSlug = sanitizeTenantSlug(tenantSlug) || 'default';
  const name = String(adminData.name || '').trim();
  const email = String(adminData.email || '').trim().toLowerCase();
  const password = String(adminData.password || '');
  const linkExisting = Boolean(adminData.linkExisting);

  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Valid administrator name and email are required.');
  }

  if (!linkExisting) {
    if (password.length < 8) {
      throw new Error('Temporary password must be at least 8 characters.');
    }
    await createSecondaryAuthUser(email, password);
  } else {
    const existing = await getDoc(doc(db, 'users', email));
    if (existing.exists() && ['owner', 'superadmin'].includes((existing.data()?.role || '').toLowerCase())) {
      throw new Error('Cannot convert a Platform Owner account into a Campus Admin.');
    }
  }

  await setDoc(
    doc(db, 'users', email),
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
  );

  if (cleanSlug !== 'default') {
    await updateDoc(doc(db, 'tenants', cleanSlug), {
      adminEmails: arrayUnion(email),
      updatedAt: serverTimestamp()
    }).catch(() => {});
  }

  return { email, name, tenantId: cleanSlug };
}

export async function setTenantAdminActive(email, active) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return;
  await updateDoc(doc(db, 'users', cleanEmail), {
    role: active ? 'admin' : 'revoked',
    status: active ? 'Active' : 'Terminated',
    updatedAt: serverTimestamp()
  });
}

export async function fetchPlatformMetrics(tenants = []) {
  const todayStr = new Date().toISOString().split('T')[0];

  let activeAdmins = 0;
  try {
    const adminSnap = await getCountFromServer(query(collection(db, 'users'), where('role', '==', 'admin')));
    activeAdmins = adminSnap.data().count;
  } catch {
    activeAdmins = 0;
  }

  const partitionKeys = new Set(['default', ...tenants.map((t) => t.id).filter(Boolean)]);
  let totalBuses = 0;
  let totalStudents = 0;
  let todayBoardings = 0;

  await Promise.all(
    Array.from(partitionKeys).map(async (key) => {
      try {
        const busCol = key === 'default' ? collection(db, 'buses') : collection(db, 'tenants', key, 'buses');
        const stuCol = key === 'default' ? collection(db, 'students') : collection(db, 'tenants', key, 'students');
        const boardCol =
          key === 'default' ? collection(db, 'daily_boardings') : collection(db, 'tenants', key, 'daily_boardings');

        const [busCnt, stuCnt, boardCnt] = await Promise.all([
          getCountFromServer(busCol).then((s) => s.data().count).catch(() => 0),
          getCountFromServer(stuCol).then((s) => s.data().count).catch(() => 0),
          getCountFromServer(query(boardCol, where('date', '==', todayStr)))
            .then((s) => s.data().count)
            .catch(() => 0)
        ]);
        totalBuses += busCnt;
        totalStudents += stuCnt;
        todayBoardings += boardCnt;
      } catch {
        // ignore inactive/missing subcollections
      }
    })
  );

  return {
    totalTenants: tenants.length,
    activeTenants: tenants.filter((t) => (t.status || 'active') === 'active').length,
    activeAdmins,
    totalBuses,
    totalStudents,
    todayBoardings
  };
}
