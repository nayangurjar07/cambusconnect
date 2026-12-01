// src/services/auth.js
import {
  auth,
  db,
  signInWithEmailAndPassword,
  firebaseSignOut,
  GoogleAuthProvider,
  signInWithPopup,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  getActiveTenantKey,
  setActiveTenantKey,
  sanitizeTenantSlug,
  PRIMARY_TENANT_SLUG,
  isDedicatedCampusFirebaseActive
} from '../config/firebase';
import { getTenantConfig } from './tenants';

function isRoleCompatible(expected, actual) {
  if (!expected) return true;
  if (expected === actual) return true;
  if (expected === 'admin' && (actual === 'owner' || actual === 'superadmin')) return true;
  if (expected === 'driver' && actual === 'conductor') return true;
  return false;
}

async function resolveAndValidateUserProfile(email, expectedRole, tenantContext = null) {
  const cleanEmail = String(email || '').toLowerCase().trim();
  const contextTenantKey = sanitizeTenantSlug(tenantContext?.tenantKey || getActiveTenantKey()) || 'default';
  const isSubdomainLocked = Boolean(tenantContext?.isSubdomainLocked);

  const userDocRef = doc(db, 'users', cleanEmail);
  const userDocSnap = await getDoc(userDocRef);

  let userData = null;
  if (userDocSnap.exists()) {
    userData = userDocSnap.data();
  } else {
    // Fallback: check root students collection, then subdomain students subcollection
    let studentDocSnap = await getDoc(doc(db, 'students', cleanEmail));
    let inferredTenant = 'default';

    if (!studentDocSnap.exists() && contextTenantKey !== 'default') {
      studentDocSnap = await getDoc(doc(db, 'tenants', contextTenantKey, 'students', cleanEmail));
      if (studentDocSnap.exists()) {
        inferredTenant = contextTenantKey;
      }
    }

    if (studentDocSnap.exists()) {
      const sData = studentDocSnap.data();
      inferredTenant = sanitizeTenantSlug(sData.tenantId || inferredTenant) || 'default';
      userData = { ...sData, tenantId: inferredTenant, role: 'student' };

      // Self-heal user profile mirror for cross-system authorization
      try {
        await setDoc(
          userDocRef,
          {
            name: sData.name || cleanEmail.split('@')[0],
            email: cleanEmail,
            role: 'student',
            status: sData.status || 'Active',
            tenantId: inferredTenant,
            updatedAt: serverTimestamp()
          },
          { merge: true }
        );
      } catch (syncErr) {
        console.warn('[Auth] Non-blocking user doc sync notice:', syncErr);
      }
    } else {
      await firebaseSignOut(auth).catch(() => {});
      throw new Error('Profile record not found in system database. Please contact your campus transport administrator.');
    }
  }

  const resolvedRole = String(userData.role || expectedRole || 'student').toLowerCase().trim();
  const status = String(userData.status || 'Active').trim();
  if (resolvedRole === 'revoked' || status === 'Terminated' || status === 'Suspended') {
    await firebaseSignOut(auth).catch(() => {});
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('userRole');
    throw new Error('Access Denied: Your account access has been revoked or suspended.');
  }

  const normExpected = String(expectedRole || '').toLowerCase().trim();
  if (normExpected && !isRoleCompatible(normExpected, resolvedRole)) {
    await firebaseSignOut(auth).catch(() => {});
    localStorage.clear();
    sessionStorage.clear();
    if (normExpected === 'admin') {
      throw new Error('Access Denied: Your account does not have Admin privileges.');
    }
    if (normExpected === 'driver') {
      throw new Error('Access Denied: Your account does not have Driver/Conductor privileges.');
    }
    if (normExpected === 'student') {
      throw new Error('Access Denied: This portal is restricted to registered students.');
    }
    throw new Error(`Access Denied: Account registered as "${resolvedRole}", unauthorized for ${expectedRole} portal.`);
  }

  const rawTenantId = sanitizeTenantSlug(userData.tenantId);
  const canonicalTenantId =
    (!rawTenantId || rawTenantId === 'default') && !isDedicatedCampusFirebaseActive()
      ? PRIMARY_TENANT_SLUG
      : (rawTenantId || 'default');
  const isOwnerRole = resolvedRole === 'owner' || resolvedRole === 'superadmin';

  // Enforce strict subdomain boundary for non-owner users
  const matchesPrimaryAlias =
    !isDedicatedCampusFirebaseActive() &&
    ['default', PRIMARY_TENANT_SLUG].includes(canonicalTenantId) &&
    ['default', PRIMARY_TENANT_SLUG].includes(contextTenantKey);
  if (isSubdomainLocked && !isOwnerRole && contextTenantKey !== 'default' && canonicalTenantId !== contextTenantKey && !matchesPrimaryAlias) {
    await firebaseSignOut(auth).catch(() => {});
    localStorage.clear();
    sessionStorage.clear();
    throw new Error(`Access Denied: This portal belongs to "${contextTenantKey.toUpperCase()}". Please sign in on your own campus subdomain.`);
  }

  // Enforce tenant suspension state for non-owners
  if (!isOwnerRole && canonicalTenantId !== 'default') {
    const targetTenantConfig =
      tenantContext?.tenant?.id === canonicalTenantId
        ? tenantContext.tenant
        : await getTenantConfig(canonicalTenantId);

    if (targetTenantConfig && ['suspended', 'decommissioned'].includes((targetTenantConfig.status || '').toLowerCase())) {
      await firebaseSignOut(auth).catch(() => {});
      throw new Error('This campus transit workspace is currently suspended. Contact platform support.');
    }
  }

  // Check pass validity if student
  if (resolvedRole === 'student' && userData.passValidity) {
    const expiry = new Date(userData.passValidity);
    if (!isNaN(expiry.getTime()) && expiry < new Date()) {
      await firebaseSignOut(auth).catch(() => {});
      throw new Error(`Your bus pass expired on ${expiry.toLocaleDateString()}. Please contact transport administration to renew.`);
    }
  }

  const activePartition = isOwnerRole ? contextTenantKey : canonicalTenantId;
  setActiveTenantKey(activePartition);

  userData.role = resolvedRole;
  userData.email = cleanEmail;
  userData.tenantId = canonicalTenantId;

  localStorage.setItem('isLoggedIn', 'true');
  localStorage.setItem('userEmail', cleanEmail);
  localStorage.setItem('userRole', resolvedRole);
  localStorage.setItem('userTenantId', canonicalTenantId);
  localStorage.setItem('activeTenantKey', activePartition);
  localStorage.setItem('instituteId', cleanEmail.split('@')[1] || activePartition);

  if (resolvedRole === 'student') {
    localStorage.setItem('student', JSON.stringify({ id: cleanEmail, email: cleanEmail, ...userData }));
  } else if (resolvedRole === 'admin') {
    localStorage.setItem('adminName', userData.name || 'Campus Administrator');
  } else if (isOwnerRole) {
    localStorage.setItem('ownerName', userData.name || 'Platform Owner');
  }

  return userData;
}

export async function loginUser(rawEmailOrId, password, expectedRole = null, tenantContext = null) {
  let email = String(rawEmailOrId || '').trim();

  if (!email.includes('@')) {
    const fallbackDomain =
      tenantContext?.tenant?.emailDomains?.[0] ||
      (typeof window !== 'undefined' && window.CAMBUS_CONFIG?.defaultDomain) ||
      import.meta.env.VITE_DEFAULT_TENANT_DOMAIN ||
      '';

    if (!fallbackDomain) {
      throw new Error('Please enter your full institutional email address (e.g. name@campus.edu).');
    }
    email = `${email.toLowerCase()}@${String(fallbackDomain).toLowerCase().trim()}`;
  } else {
    email = email.toLowerCase();
  }

  const userCredential = await signInWithEmailAndPassword(auth, email, password);
  const profile = await resolveAndValidateUserProfile(email, expectedRole, tenantContext);

  return {
    user: userCredential.user,
    profile
  };
}

export async function loginWithGoogle(expectedRole = null, tenantContext = null) {
  if (typeof window !== 'undefined' && window.CambusBridge) {
    throw new Error('Google SSO popups are not available in the standalone Android APK. Please sign in using your Student ID / Email and password.');
  }

  const provider = new GoogleAuthProvider();
  const domainHint =
    tenantContext?.tenant?.emailDomains?.[0] ||
    (typeof window !== 'undefined' && window.CAMBUS_CONFIG?.defaultDomain) ||
    import.meta.env.VITE_DEFAULT_TENANT_DOMAIN ||
    '';

  const customParams = { prompt: 'select_account' };
  if (domainHint) {
    customParams.hd = String(domainHint).toLowerCase().trim();
  }
  provider.setCustomParameters(customParams);

  const result = await signInWithPopup(auth, provider);
  const email = (result.user.email || '').toLowerCase().trim();
  const profile = await resolveAndValidateUserProfile(email, expectedRole, tenantContext);

  return { user: result.user, profile };
}

export async function logoutUser() {
  try {
    if (typeof window !== 'undefined' && window.CambusBridge?.stopLocationService) {
      window.CambusBridge.stopLocationService();
    }
    await firebaseSignOut(auth);
  } catch (err) {
    console.warn('Sign out error:', err);
  }
  localStorage.removeItem('isLoggedIn');
  localStorage.removeItem('userEmail');
  localStorage.removeItem('userRole');
  localStorage.removeItem('userTenantId');
  localStorage.removeItem('activeTenantKey');
  localStorage.removeItem('instituteId');
  localStorage.removeItem('student');
  localStorage.removeItem('adminName');
  localStorage.removeItem('ownerName');
}
