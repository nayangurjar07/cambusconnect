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
  auth,
  onAuthStateChanged,
  db,
  doc,
  getDoc
} from '../config/firebase';
import {
  DEFAULT_SAAS_BRANDING,
  getPrimaryEnvMetadata,
  getTenantConfig,
  resolveTenantByCustomDomain,
  subscribeToAllTenants
} from '../services/tenants';
import {
  DEFAULT_LEAFLET_TILE_URL,
  DEFAULT_MAP_PROVIDER,
  resolveMapProvider,
  readVersionedLocalCache,
  writeVersionedLocalCache,
  syncVersionedLocalCache,
  subscribeToConfigVersion
} from '../utils/configVersionCache';

const TenantContext = createContext(null);

function getTenantCacheKey(slug) {
  return `cambus_tenant_cfg_v3_${slug || 'default'}`;
}

export function invalidateTenantConfigCache(slug) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = slug || 'default';
    window.localStorage.removeItem(`cambus_tenant_cfg_v1_${clean}`);
    window.localStorage.removeItem(`cambus_tenant_cfg_v2_${clean}`);
    window.localStorage.removeItem(getTenantCacheKey(clean));
  } catch {
    // ignore
  }
}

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
    mapProvider: DEFAULT_MAP_PROVIDER,
    tileUrl: DEFAULT_LEAFLET_TILE_URL,
    defaultZoom: 13,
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
  const [customDomainHost] = useState(initialResolution.customDomainHost || null);
  const [isSubdomainLocked, setIsSubdomainLocked] = useState(
    initialResolution.source === 'subdomain' ||
    initialResolution.source === 'query' ||
    initialResolution.source === 'custom_domain'
  );
  const [tenant, setTenant] = useState(() => makeFallbackTenant(initialKey));
  const isNonPrimaryInitial = Boolean(
    initialKey && initialKey !== 'default' && initialKey !== PRIMARY_TENANT_SLUG
  );
  const [tenantLoading, setTenantLoading] = useState(
    Boolean((initialResolution.slug && initialResolution.slug !== 'default') || initialResolution.customDomainHost || isNonPrimaryInitial)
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

  // Resolve custom hostname domain dynamically against `tenants` collection if applicable
  useEffect(() => {
    if (!customDomainHost) return;
    let active = true;
    resolveTenantByCustomDomain(customDomainHost)
      .then((matchedTenant) => {
        if (!active) return;
        const resolvedSlug = sanitizeTenantSlug(matchedTenant?.slug || matchedTenant?.id);
        if (resolvedSlug && resolvedSlug !== 'default') {
          setActiveTenantKey(resolvedSlug);
          setTenantKey(resolvedSlug);
          setIsSubdomainLocked(true);
        } else {
          setIsSubdomainLocked(false);
          setTenantLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setIsSubdomainLocked(false);
          setTenantLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [customDomainHost]);

  const fetchMergedTenantProfile = useCallback(async (targetKey) => {
    const docData = await getTenantConfig(targetKey);
    if (!docData) return null;

    if (targetKey !== 'default' && docData.firebaseConfig) {
      await switchTenant(targetKey, docData.firebaseConfig).catch(() => {});
    } else if (targetKey === 'default' || targetKey === PRIMARY_TENANT_SLUG) {
      await switchTenant(targetKey).catch(() => {});
    }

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
      // Colors are managed strictly via Owner portal (never overwritten by campusProfile)
      colors: {
        ...DEFAULT_SAAS_BRANDING.colors,
        ...(profileOverlay?.branding?.colors || {}),
        ...(docData.branding?.colors || {})
      }
    };

    const mergedSettings = {
      ...(docData.settings || {}),
      ...(profileOverlay?.settings || {})
    };

    const mapCenter =
      profileOverlay?.mapCenter ||
      profileOverlay?.campusCenter ||
      docData.mapCenter ||
      docData.campusCenter ||
      null;

    const mapProvider = resolveMapProvider(
      profileOverlay?.mapProvider || mergedSettings.mapProvider || docData.mapProvider
    );

    const tileUrl =
      profileOverlay?.tileUrl ||
      mergedSettings.tileUrl ||
      docData.tileUrl ||
      DEFAULT_LEAFLET_TILE_URL;

    const defaultZoom = Number(
      profileOverlay?.defaultZoom ?? mergedSettings.defaultZoom ?? docData.defaultZoom ?? 13
    ) || 13;

    return {
      ...makeFallbackTenant(targetKey),
      ...docData,
      ...(mapCenter ? { mapCenter, campusCenter: mapCenter } : {}),
      mapProvider,
      tileUrl,
      defaultZoom,
      profileOverlayLoaded: Boolean(profileOverlay),
      settings: {
        ...mergedSettings,
        mapProvider,
        tileUrl,
        defaultZoom
      },
      branding: mergedBranding
    };
  }, []);

  // Sync via RTDB configVersion + localStorage (0 Firestore reads unless configVersion changed)
  useEffect(() => {
    let active = true;
    setActiveTenantKey(tenantKey);

    if (!tenantKey) {
      setTenant(makeFallbackTenant('default'));
      setTenantLoading(false);
      return;
    }

    const storageKey = getTenantCacheKey(tenantKey);

    const applyHydrated = async (hydrated) => {
      if (!active) return;
      if (!hydrated) {
        const isPrimary = tenantKey === 'default' || tenantKey === PRIMARY_TENANT_SLUG;
        setTenantNotFound(!isPrimary);
        setTenant(makeFallbackTenant(tenantKey));
        setTenantLoading(false);
        return;
      }
      if (tenantKey !== 'default' && hydrated.firebaseConfig) {
        await switchTenant(tenantKey, hydrated.firebaseConfig).catch(() => {});
      } else if (tenantKey === 'default' || tenantKey === PRIMARY_TENANT_SLUG) {
        await switchTenant(tenantKey).catch(() => {});
      }
      if (active) {
        setTenantNotFound(false);
        setTenant(hydrated);
        setTenantLoading(false);
      }
    };

    // Immediate zero-flash boot from versioned localStorage cache if present
    const existingCache = readVersionedLocalCache(storageKey);
    if (existingCache?.data) {
      applyHydrated(existingCache.data);
    } else {
      syncVersionedLocalCache({
        storageKey,
        remoteVersion: 0,
        fetchFresh: () => fetchMergedTenantProfile(tenantKey)
      })
        .then((res) => applyHydrated(res.data))
        .catch(() => {
          if (active) setTenantLoading(false);
        });
    }

    // Listen to lightweight 10-byte RTDB `meta/configVersion` for instant multi-client invalidation
    const unsubVersion = subscribeToConfigVersion(tenantKey, (remoteVersion) => {
      syncVersionedLocalCache({
        storageKey,
        remoteVersion,
        fetchFresh: () => fetchMergedTenantProfile(tenantKey)
      })
        .then((res) => {
          if (!res.fromCache || !existingCache) {
            applyHydrated(res.data);
          }
        })
        .catch(() => {});
    });

    // After sign-in, ensure campusProfile (mapCenter/branding) is hydrated once if pre-auth cache lacked it
    let unsubAuthOverlay = () => {};
    if (auth) {
      unsubAuthOverlay = onAuthStateChanged(auth, (fbUser) => {
        if (!fbUser) return;
        const curCache = readVersionedLocalCache(storageKey);
        if (curCache && curCache.data?.profileOverlayLoaded === false) {
          fetchMergedTenantProfile(tenantKey)
            .then((fresh) => {
              if (fresh) {
                writeVersionedLocalCache(storageKey, curCache.version || 0, fresh);
                applyHydrated(fresh);
              }
            })
            .catch(() => {});
        }
      });
    }

    return () => {
      active = false;
      unsubVersion();
      unsubAuthOverlay();
    };
  }, [tenantKey, fetchMergedTenantProfile]);

  // Platform Owner live directory subscription (strictly gated to Owner Control Plane)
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
    setTenant((prev) => {
      const updated = {
        ...prev,
        ...(brandingUpdates?.mapProvider ? { mapProvider: brandingUpdates.mapProvider } : {}),
        ...(brandingUpdates?.tileUrl ? { tileUrl: brandingUpdates.tileUrl } : {}),
        ...(brandingUpdates?.mapCenter ? { mapCenter: brandingUpdates.mapCenter, campusCenter: brandingUpdates.mapCenter } : {}),
        ...(brandingUpdates?.defaultZoom != null ? { defaultZoom: brandingUpdates.defaultZoom } : {}),
        ...(brandingUpdates?.settings ? { settings: { ...(prev.settings || {}), ...brandingUpdates.settings } } : {}),
        branding: {
          ...prev.branding,
          ...(brandingUpdates?.colors || brandingUpdates?.name || brandingUpdates?.shortName ? brandingUpdates : {}),
          colors: {
            ...prev.branding?.colors,
            ...(brandingUpdates?.colors || {})
          }
        }
      };
      const existing = readVersionedLocalCache(getTenantCacheKey(tenantKey));
      writeVersionedLocalCache(getTenantCacheKey(tenantKey), existing?.version || 0, updated);
      return updated;
    });
  }, [tenantKey]);

  const changeTenant = useCallback(async (newKey) => {
    const clean = sanitizeTenantSlug(newKey);
    if (!clean) {
      throw new Error('Invalid tenant identifier.');
    }
    setActiveTenantKey(clean);
    setTenantKey(clean);
    return clean;
  }, []);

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
        invalidateTenantConfigCache,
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
