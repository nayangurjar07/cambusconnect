// src/contexts/AuthContext.jsx
/**
 * Authentication Context & Security Gateway
 *
 * Implements zero-trust role-based session management backed by Firebase Auth.
 * - Eliminates client-side auth bypass: `isAuthenticated` requires an active Firebase Auth user AND valid active Firestore role
 * - Enforces tenant isolation & automatic revocation if an Admin/Owner suspends an account
 */
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import {
  auth,
  onAuthStateChanged,
  db,
  ownerAuth,
  ownerDb,
  isOwnerFirebaseConfigured,
  signInWithEmailAndPassword,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  firebaseSignOut,
  getActiveTenantKey,
  setActiveTenantKey,
  sanitizeTenantSlug,
  PRIMARY_TENANT_SLUG,
  isDedicatedCampusFirebaseActive
} from '../config/firebase';
import { loginUser, loginWithGoogle, logoutUser } from '../services/auth';
import { useTenant } from './TenantContext';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const {
    tenantKey,
    tenant,
    tenantLoading,
    campusFirebaseVersion,
    isSubdomainLocked,
    changeTenant,
    setOwnerDirectoryEnabled
  } = useTenant();
  const [currentUser, setCurrentUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);

  // Dedicated Owner Control-Plane Auth (isolated from campus Firebase)
  const [ownerUser, setOwnerUser] = useState(null);
  const [ownerProfile, setOwnerProfile] = useState(null);
  const [ownerRole, setOwnerRole] = useState(null);
  const [ownerLoading, setOwnerLoading] = useState(isOwnerFirebaseConfigured);

  const profileUnsubRef = useRef(null);
  const claimSyncThrottleRef = useRef(new Map()); // sig -> lastRefreshMs

  const clearSessionState = () => {
    setProfile(null);
    setRole(null);
    setOwnerDirectoryEnabled?.(false);
    localStorage.removeItem('isLoggedIn');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userRole');
    localStorage.removeItem('userTenantId');
    localStorage.removeItem('instituteId');
    localStorage.removeItem('student');
    localStorage.removeItem('adminName');
    localStorage.removeItem('ownerName');
  };

  const syncTokenClaimsWithProfile = async (fbUser, profileData) => {
    if (!fbUser || !profileData) return true;

    const resolvedRole = String(profileData.role || 'student').toLowerCase().trim();
    const resolvedStatus = String(profileData.status || 'Active').trim();
    const profileRevoked =
      profileData.revoked === true ||
      resolvedRole === 'revoked' ||
      resolvedStatus === 'Terminated' ||
      resolvedStatus === 'Suspended';

    if (profileRevoked) {
      clearSessionState();
      await firebaseSignOut(auth).catch(() => {});
      return false;
    }

    try {
      const tokenRes = await fbUser.getIdTokenResult();
      const claims = tokenRes?.claims || {};
      const claimRole = claims.role != null ? String(claims.role).toLowerCase().trim() : '';
      const claimTenantId = sanitizeTenantSlug(claims.tenantId) || 'default';
      const claimAssignedBusId = claims.assignedBusId ? String(claims.assignedBusId).trim() : null;
      const claimRevoked = claims.revoked === true;

      const rawProfileTenant = sanitizeTenantSlug(profileData.tenantId);
      const profileTenantId =
        (!rawProfileTenant || rawProfileTenant === 'default') && !isDedicatedCampusFirebaseActive()
          ? PRIMARY_TENANT_SLUG
          : (rawProfileTenant || 'default');
      const rawProfileBusId = profileData.assignedBusId ? String(profileData.assignedBusId).trim() : null;
      const hasBusNumberHint = Boolean(
        profileData.assignedBus || profileData.assignedBusNumber || profileData.busNumber
      );

      const roleDrifted = !claimRole || claimRole !== resolvedRole;
      const tenantDrifted = claims.tenantId == null || !claimTenantId || claimTenantId !== profileTenantId;
      const busDrifted =
        rawProfileBusId !== null
          ? claimAssignedBusId !== rawProfileBusId
          : (hasBusNumberHint ? claimAssignedBusId === null : claimAssignedBusId !== null);
      const revokedDrifted = claimRevoked !== false;

      if (roleDrifted || tenantDrifted || busDrifted || revokedDrifted) {
        const signature = `${fbUser.uid}|${resolvedRole}|${profileTenantId}|${rawProfileBusId || ''}|0`;
        const now = Date.now();
        const lastRefreshAt = claimSyncThrottleRef.current.get(signature) || 0;
        if (now - lastRefreshAt >= 30000) {
          claimSyncThrottleRef.current.set(signature, now);
          if (claimSyncThrottleRef.current.size > 20) {
            for (const [k, ts] of claimSyncThrottleRef.current.entries()) {
              if (now - ts >= 60000) claimSyncThrottleRef.current.delete(k);
            }
          }
          const currentToken = await fbUser.getIdToken().catch(() => null);
          if (currentToken && typeof fetch === 'function') {
            const syncRes = await fetch('/api/sync-claims', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${currentToken}`
              },
              body: JSON.stringify({})
            }).catch(() => null);

            if (syncRes && syncRes.ok) {
              await fbUser.getIdToken(true).catch(() => {});
            }
          }
        }
      }
    } catch {
      // ignore transient ID token check errors
    }

    return true;
  };

  const applyVerifiedProfile = (data, email) => {
    if (!data) {
      clearSessionState();
      return;
    }

    const resolvedRole = String(data.role || 'student').toLowerCase().trim();
    const status = String(data.status || 'Active').trim();
    if (data.revoked === true || resolvedRole === 'revoked' || status === 'Terminated' || status === 'Suspended') {
      clearSessionState();
      firebaseSignOut(auth).catch(() => {});
      return;
    }

    const rawTenantId = sanitizeTenantSlug(data.tenantId);
    const canonicalTenantId =
      (!rawTenantId || rawTenantId === 'default') && !isDedicatedCampusFirebaseActive()
        ? PRIMARY_TENANT_SLUG
        : (rawTenantId || 'default');
    const isOwnerRole = resolvedRole === 'owner' || resolvedRole === 'superadmin';

    const hydrated = {
      ...data,
      role: resolvedRole,
      email,
      tenantId: canonicalTenantId
    };

    setProfile(hydrated);
    setRole(resolvedRole);
    setOwnerDirectoryEnabled?.(isOwnerRole);

    if (!isOwnerRole && !isSubdomainLocked && canonicalTenantId !== getActiveTenantKey()) {
      setActiveTenantKey(canonicalTenantId);
      changeTenant?.(canonicalTenantId);
    }

    localStorage.setItem('isLoggedIn', 'true');
    localStorage.setItem('userRole', resolvedRole);
    localStorage.setItem('userEmail', email);
    localStorage.setItem('userTenantId', canonicalTenantId);
    localStorage.setItem('instituteId', email.split('@')[1] || canonicalTenantId);
    if (resolvedRole === 'student') {
      localStorage.setItem('student', JSON.stringify({ id: email, email, ...hydrated }));
    }
  };

  useEffect(() => {
    if (tenantLoading) return;

    const clearProfileSub = () => {
      if (profileUnsubRef.current) {
        profileUnsubRef.current();
        profileUnsubRef.current = null;
      }
    };

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      clearProfileSub();
      if (user) {
        setCurrentUser(user);
        const email = user.email ? user.email.toLowerCase().trim() : '';

        let fallbackChecked = false;
        const userDocRef = doc(db, 'users', email);

        // Attach onSnapshot directly to deliver initial read + live updates (avoids duplicate getDoc + onSnapshot read)
        profileUnsubRef.current = onSnapshot(
          userDocRef,
          async (userDocSnap) => {
            if (userDocSnap.exists()) {
              const liveData = { ...userDocSnap.data() };
              const allowed = await syncTokenClaimsWithProfile(user, liveData);
              if (allowed) {
                applyVerifiedProfile(liveData, email);
              }
              setLoading(false);
              return;
            }

            if (fallbackChecked) {
              clearSessionState();
              setLoading(false);
              return;
            }
            fallbackChecked = true;

            try {
              let studentDocRef = doc(db, 'students', email);
              let studentDocSnap = await getDoc(studentDocRef);
              let inferredTenant = 'default';

              if (!studentDocSnap.exists() && tenantKey && tenantKey !== 'default') {
                const tenantStudentRef = doc(db, 'tenants', tenantKey, 'students', email);
                const tenantStudentSnap = await getDoc(tenantStudentRef);
                if (tenantStudentSnap.exists()) {
                  studentDocRef = tenantStudentRef;
                  studentDocSnap = tenantStudentSnap;
                  inferredTenant = tenantKey;
                }
              }

              if (studentDocSnap.exists()) {
                const sData = studentDocSnap.data();
                inferredTenant = sanitizeTenantSlug(sData.tenantId || inferredTenant) || 'default';
                const resolvedData = { ...sData, email, role: 'student', tenantId: inferredTenant };
                const allowed = await syncTokenClaimsWithProfile(user, resolvedData);
                if (allowed) {
                  applyVerifiedProfile(resolvedData, email);
                }
                setLoading(false);

                if (allowed) {
                  try {
                    await setDoc(
                      userDocRef,
                      {
                        name: sData.name || email.split('@')[0],
                        email,
                        role: 'student',
                        status: sData.status || 'Active',
                        tenantId: inferredTenant
                      },
                      { merge: true }
                    );
                  } catch (syncErr) {
                    console.warn('[AuthContext] Non-blocking user doc sync notice:', syncErr);
                  }
                }
              } else {
                console.warn(`[AuthContext] No verified Firestore profile found for: ${email}`);
                clearSessionState();
                setLoading(false);
              }
            } catch (e) {
              console.error('[AuthContext] Failed to retrieve user profile from Firestore:', e);
              clearSessionState();
              setLoading(false);
            }
          },
          (err) => {
            console.warn('[AuthContext] Live profile listener notice:', err);
            setLoading(false);
          }
        );
      } else {
        setCurrentUser(null);
        clearSessionState();
        setLoading(false);
      }
    });

    return () => {
      clearProfileSub();
      unsubscribe();
    };
  }, [tenantLoading, campusFirebaseVersion]);

  // Dedicated Owner Control-Plane Auth Listener (never touches campus Firebase)
  useEffect(() => {
    if (!isOwnerFirebaseConfigured || !ownerAuth || !ownerDb) {
      setOwnerUser(null);
      setOwnerProfile(null);
      setOwnerRole(null);
      setOwnerLoading(false);
      return;
    }

    const unsub = onAuthStateChanged(ownerAuth, async (fbUser) => {
      if (!fbUser) {
        setOwnerUser(null);
        setOwnerProfile(null);
        setOwnerRole(null);
        setOwnerDirectoryEnabled?.(false);
        setOwnerLoading(false);
        return;
      }

      const email = (fbUser.email || '').toLowerCase().trim();
      try {
        const snap = await getDoc(doc(ownerDb, 'users', email));
        const data = snap.exists() ? snap.data() : null;
        const resolvedRole = String(data?.role || '').toLowerCase().trim();
        const status = String(data?.status || 'Active').trim();
        if (data && (resolvedRole === 'owner' || resolvedRole === 'superadmin') && status !== 'Terminated' && status !== 'Suspended') {
          setOwnerUser(fbUser);
          setOwnerProfile({ ...data, email, role: resolvedRole });
          setOwnerRole(resolvedRole);
          setOwnerDirectoryEnabled?.(true);
        } else {
          await firebaseSignOut(ownerAuth).catch(() => {});
          setOwnerUser(null);
          setOwnerProfile(null);
          setOwnerRole(null);
          setOwnerDirectoryEnabled?.(false);
        }
      } catch (err) {
        console.warn('[AuthContext] Owner profile lookup error:', err);
        setOwnerUser(null);
        setOwnerProfile(null);
        setOwnerRole(null);
        setOwnerDirectoryEnabled?.(false);
      } finally {
        setOwnerLoading(false);
      }
    });

    return () => unsub();
  }, [setOwnerDirectoryEnabled]);

  // Push fresh Firebase ID token to native Android background service
  useEffect(() => {
    if (typeof window === 'undefined' || !window.CambusBridge?.updateAuthToken || !currentUser) return;
    let active = true;
    const syncNativeToken = async () => {
      try {
        const freshToken = await currentUser.getIdToken();
        if (active && freshToken) {
          window.CambusBridge.updateAuthToken(freshToken);
        }
      } catch {
        // ignore transient refresh failure
      }
    };
    syncNativeToken();
    const timer = setInterval(syncNativeToken, 25 * 60 * 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [currentUser]);

  const login = async (email, password, expectedRole = null) => {
    setLoading(true);
    try {
      const res = await loginUser(email, password, expectedRole, { tenantKey, tenant, isSubdomainLocked });
      setCurrentUser(res.user);
      applyVerifiedProfile(res.profile, res.profile.email);
      return res;
    } finally {
      setLoading(false);
    }
  };

  const loginGoogle = async (expectedRole = null) => {
    setLoading(true);
    try {
      const res = await loginWithGoogle(expectedRole, { tenantKey, tenant, isSubdomainLocked });
      setCurrentUser(res.user);
      applyVerifiedProfile(res.profile, res.profile.email);
      return res;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    if (typeof window !== 'undefined' && window.CambusCache && typeof window.CambusCache.clearAll === 'function') {
      window.CambusCache.clearAll();
    }
    await logoutUser();
    setCurrentUser(null);
    clearSessionState();
  };

  const ownerLogin = async (email, password) => {
    if (!isOwnerFirebaseConfigured || !ownerAuth || !ownerDb) {
      throw new Error('Dedicated Owner Firebase is not configured yet. Add VITE_OWNER_FIREBASE_* first.');
    }
    const cleanEmail = String(email || '').toLowerCase().trim();
    const cred = await signInWithEmailAndPassword(ownerAuth, cleanEmail, password);
    const snap = await getDoc(doc(ownerDb, 'users', cleanEmail));
    const data = snap.exists() ? snap.data() : null;
    const resolvedRole = String(data?.role || '').toLowerCase().trim();
    if (!data || !['owner', 'superadmin'].includes(resolvedRole)) {
      await firebaseSignOut(ownerAuth).catch(() => {});
      throw new Error('Access Denied: Account does not have Platform Owner privileges in the Owner Firebase.');
    }
    const hydrated = { ...data, email: cleanEmail, role: resolvedRole };
    setOwnerUser(cred.user);
    setOwnerProfile(hydrated);
    setOwnerRole(resolvedRole);
    setOwnerDirectoryEnabled?.(true);
    return { user: cred.user, profile: hydrated };
  };

  const ownerLogout = async () => {
    if (ownerAuth) {
      await firebaseSignOut(ownerAuth).catch(() => {});
    }
    setOwnerUser(null);
    setOwnerProfile(null);
    setOwnerRole(null);
    setOwnerDirectoryEnabled?.(false);
  };

  const refreshProfile = async () => {
    if (!currentUser?.email) return;
    try {
      const email = currentUser.email.toLowerCase().trim();
      let snap = await getDoc(doc(db, 'users', email));
      if (!snap.exists()) {
        snap = await getDoc(doc(db, 'students', email));
      }
      if (!snap.exists() && tenantKey && tenantKey !== 'default') {
        snap = await getDoc(doc(db, 'tenants', tenantKey, 'students', email));
      }
      if (snap.exists()) {
        applyVerifiedProfile({ ...snap.data() }, email);
      }
    } catch (e) {
      console.warn('[AuthContext] Error refreshing profile:', e);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        user: profile,
        profile,
        role,
        tenantId: profile?.tenantId || tenantKey || 'default',
        isAuthenticated: Boolean(currentUser && role),
        loading,
        login,
        loginGoogle,
        logout,
        refreshProfile,
        isOwnerFirebaseConfigured,
        ownerUser,
        ownerProfile,
        ownerRole,
        ownerAuthenticated: Boolean(ownerUser && (ownerRole === 'owner' || ownerRole === 'superadmin')),
        ownerLoading,
        ownerLogin,
        ownerLogout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
