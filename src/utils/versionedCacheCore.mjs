// src/utils/versionedCacheCore.mjs
// Pure RTDB configVersion + localStorage sync primitives (environment-agnostic ESM)

export function getRtdbConfigVersionPath(tenantId = 'default') {
  const clean = String(tenantId || 'default').trim().toLowerCase() || 'default';
  return clean !== 'default' ? `tenants/${clean}/meta/configVersion` : 'meta/configVersion';
}

export function readVersionedLocalCache(storageKey, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.data != null && typeof parsed.version === 'number') {
      return parsed;
    }
    storage.removeItem(storageKey);
  } catch {
    // ignore corrupted cache entries
  }
  return null;
}

export function writeVersionedLocalCache(storageKey, version, data, storage = typeof window !== 'undefined' ? window.localStorage : null) {
  if (!storage || data == null) return;
  try {
    storage.setItem(storageKey, JSON.stringify({ version: Number(version) || 0, data }));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure cache sync primitive:
 * - Returns cached data immediately with 0 Firestore reads when remoteVersion === cached.version
 * - Invokes fetchFresh() once and updates localStorage when versions differ or cache is missing
 */
export async function syncVersionedLocalCache({
  storageKey,
  remoteVersion = 0,
  fetchFresh,
  storage = typeof window !== 'undefined' ? window.localStorage : null
}) {
  const targetVersion = remoteVersion == null ? 0 : Number(remoteVersion) || 0;
  const cached = readVersionedLocalCache(storageKey, storage);

  if (cached && cached.version === targetVersion) {
    return { fromCache: true, version: targetVersion, data: cached.data };
  }

  const freshData = await fetchFresh();
  writeVersionedLocalCache(storageKey, targetVersion, freshData, storage);
  return { fromCache: false, version: targetVersion, data: freshData };
}
