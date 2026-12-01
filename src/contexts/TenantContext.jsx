// src/contexts/TenantContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  getActiveTenant,
  setActiveTenantKey,
  switchTenant,
  subscribeCampusFirebaseChange,
  getCampusFirebaseVersion,
  resolveTenantSubdomain,
  sanitizeTenantSlug,
  PRIMARY_TENANT_SLUG,
  db,
  doc,
  getDoc
} from '../config/firebase';
import {
  DEFAULT_SAAS_BRANDING,
  getPrimaryEnvMetadata,
  subscribeToTenantConfig,
  subscribeToAllTenants
} from '../services/tenants';
import { applyBrandThemeColor } from '../utils/theme';

const TenantContext = createContext(null);

function toEpochMs(ts) {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function makeFallbackTenant(key) {
  const isPrimary = key === 'default' || key === PRIMARY_TENANT_SLUG;
  const meta = isPrimary ? getPrimaryEnvMetadata() : null;
  return {
    id: key,
    slug: key,
    status: 'active',
    firebaseConfig: getActiveTenant().firebaseConfig,
    branding: meta
      ? { ...DEFAULT_SAAS_BRANDING, name: meta.name, shortName: meta.shortName }
      : DEFAULT_SAAS_BRANDING,
    emailDomains: meta ? meta.emailDomains : []
  };
}

export function TenantProvider({ children }) {
  const initialResolution = resolveTenantSubdomain();
  const rawInitialKey = initialResolution.slug || getActiveTenant().id || PRIMARY_TENANT_SLUG;
  const initialKey =
    rawInitialKey === 'default' && PRIMARY_TENANT_SLUG !== 'default'
      ? PRIMARY_TENANT_SLUG
      : rawInitialKey;
  setActiveTenantKey(initialKey);

  const [tenantKey, setTenantKey] = useState(initialKey);
  const [subdomainSlug] = useState(initialResolution.slug);
  const [isSubdomainLocked] = useState(initialResolution.source === 'subdomain' || initialResolution.source === 'query');
  const [tenant, setTenant] = useState(() => makeFallbackTenant(initialKey));
  const isNonPrimaryInitial = Boolean(
    initialKey && initialKey !== 'default' && initialKey !== PRIMARY_TENANT_SLUG
  );
  const [tenantLoading, setTenantLoading] = useState(
    Boolean((initialResolution.slug && initialResolution.slug !== 'default') || isNonPrimaryInitial)
  );
  const [tenantNotFound, setTenantNotFound] = useState(false);
  const [allTenantsMap, setAllTenantsMap] = useState({});
  const [allTenantsList, setAllTenantsList] = useState([]);
  const [isOwnerDirectoryEnabled, setOwnerDirectoryEnabled] = useState(false);
  const [campusFirebaseVersion, setCampusFirebaseVersion] = useState(() => getCampusFirebaseVersion());

  useEffect(() => {
    return subscribeCampusFirebaseChange((nextVersion) => {
      setCampusFirebaseVersion(nextVersion);
    });
  }, []);

  // Sync active tenant document dynamically from Firestore `/tenants/{tenantKey}`
  useEffect(() => {
    setActiveTenantKey(tenantKey);

    if (!tenantKey) {
      setTenant(makeFallbackTenant('default'));
      setTenantLoading(false);
      return;
    }

    if (tenantKey !== 'default' && tenantKey !== PRIMARY_TENANT_SLUG) {
      setTenantLoading(true);
    }

    const unsub = subscribeToTenantConfig(
      tenantKey,
      async (docData) => {
        if (!docData) {
          setTenant(makeFallbackTenant(tenantKey));
          setTenantNotFound(false);
        } else if (docData.exists === false && tenantKey !== 'default' && tenantKey !== PRIMARY_TENANT_SLUG) {
          setTenantNotFound(true);
          setTenant(makeFallbackTenant(tenantKey));
        } else {
          setTenantNotFound(false);
          if (tenantKey !== 'default' && docData.firebaseConfig) {
            await switchTenant(tenantKey, docData.firebaseConfig).catch(() => {});
          } else if (tenantKey === 'default' || tenantKey === PRIMARY_TENANT_SLUG) {
            await switchTenant(tenantKey).catch(() => {});
          }

          // Overlay local campusProfile (saved by Campus Admin in /admin/settings) ONLY when newer than Owner config
          let profileOverlay = null;
          try {
            const pSnap = await getDoc(doc(db, 'settings', 'campusProfile'));
            if (pSnap.exists()) profileOverlay = pSnap.data();
          } catch {
            // ignore pre-auth campus rules notice
          }

          const ownerTs = toEpochMs(docData?.brandingUpdatedAt || docData?.updatedAt);
          const profileTs = toEpochMs(profileOverlay?.brandingUpdatedAt || profileOverlay?.updatedAt);
          const ownerHasColor = Boolean(docData?.branding?.colors?.primary);
          const preferProfileOverlay = Boolean(profileOverlay?.branding) && (!ownerHasColor || profileTs > ownerTs);

          const mergedBranding = {
            ...DEFAULT_SAAS_BRANDING,
            ...(docData.branding || {}),
            ...(preferProfileOverlay ? (profileOverlay.branding || {}) : {}),
            colors: {
              ...DEFAULT_SAAS_BRANDING.colors,
              ...(docData.branding?.colors || {}),
              ...(preferProfileOverlay ? (profileOverlay.branding?.colors || {}) : {})
            }
          };

          setTenant({
            ...makeFallbackTenant(tenantKey),
            ...docData,
            ...(profileOverlay?.settings ? { settings: { ...(docData.settings || {}), ...profileOverlay.settings } } : {}),
            branding: mergedBranding
          });
        }
        setTenantLoading(false);
      },
      () => {
        setTenantLoading(false);
      }
    );

    return () => unsub();
  }, [tenantKey]);

  // Platform Owner live directory subscription
  useEffect(() => {
    if (!isOwnerDirectoryEnabled) return;
    const unsub = subscribeToAllTenants((list) => {
      setAllTenantsList(list);
      const nextMap = {};
      list.forEach((item) => {
        nextMap[item.id] = {
          ...makeFallbackTenant(item.id),
          ...item,
          branding: {
            ...DEFAULT_SAAS_BRANDING,
            ...(item.branding || {}),
            colors: {
              ...DEFAULT_SAAS_BRANDING.colors,
              ...(item.branding?.colors || {})
            }
          }
        };
      });
      setAllTenantsMap(nextMap);
    });
    return () => unsub();
  }, [isOwnerDirectoryEnabled]);

  const updateTenantBranding = useCallback((brandingUpdates) => {
    setTenant((prev) => ({
      ...prev,
      branding: {
        ...prev.branding,
        ...brandingUpdates,
        colors: {
          ...prev.branding?.colors,
          ...(brandingUpdates?.colors || {})
        }
      }
    }));
  }, []);

  const changeTenant = useCallback(async (newKey) => {
    const clean = sanitizeTenantSlug(newKey);
    if (!clean) {
      throw new Error('Invalid tenant identifier.');
    }
    setActiveTenantKey(clean);
    setTenantKey(clean);
    return clean;
  }, []);

  // Apply dynamic CSS brand color variables & document title
  useEffect(() => {
    const primaryHex = tenant?.branding?.colors?.primary || DEFAULT_SAAS_BRANDING.colors.primary;
    applyBrandThemeColor(primaryHex);
    if (tenant?.branding?.shortName && tenantKey !== 'default') {
      document.title = `${tenant.branding.shortName} · Cambus Connect`;
    } else {
      document.title = 'Cambus Connect — Intelligent Campus Transit Platform';
    }
  }, [tenant, tenantKey]);

  const tenantStatus = (tenant?.status || 'active').toLowerCase();

  return (
    <TenantContext.Provider
      value={{
        tenantKey,
        tenant,
        branding: tenant.branding || DEFAULT_SAAS_BRANDING,
        tenantStatus,
        tenantLoading,
        tenantNotFound,
        subdomainSlug,
        isSubdomainLocked,
        campusFirebaseVersion,
        changeTenant,
        updateTenantBranding,
        setOwnerDirectoryEnabled,
        allTenants: Object.keys(allTenantsMap).length > 0 ? allTenantsMap : { [tenantKey]: tenant },
        allTenantsList
      }}
    >
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return context;
}
