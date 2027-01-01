const TEMP_CACHE_EXACT_KEYS = new Set<string>([
  'bakim_takip_etiket_qr_cache_v1',
]);

function isTempLocalCacheKey(key: string): boolean {
  return key.startsWith('bakim_cache_') || TEMP_CACHE_EXACT_KEYS.has(key);
}

export interface TempCacheStats {
  totalBytes: number;
  cacheStorageBytes: number;
  cacheStorageEntries: number;
  storageBytes: number;
  storageKeys: number;
}

export interface TempCacheClearResult {
  clearedBytes: number;
  clearedCacheEntries: number;
  clearedStorageKeys: number;
  remaining: TempCacheStats;
}

export function formatBytesTr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

function measureLocalTempKeys(): { bytes: number; keys: string[] } {
  const keys: string[] = [];
  let bytes = 0;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !isTempLocalCacheKey(key)) continue;
      const val = localStorage.getItem(key) ?? '';
      keys.push(key);
      bytes += (key.length + val.length) * 2;
    }
  } catch {
    // Ignore storage access errors
  }
  return { bytes, keys };
}

async function measureCacheStorage(): Promise<{
  bytes: number;
  entries: number;
  cacheNames: string[];
}> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { bytes: 0, entries: 0, cacheNames: [] };
  }
  try {
    const cacheNames = await caches.keys();
    let bytes = 0;
    let entries = 0;
    for (const name of cacheNames) {
      try {
        const cache = await caches.open(name);
        const requests = await cache.keys();
        entries += requests.length;
        for (const req of requests) {
          try {
            const res = await cache.match(req);
            if (!res) continue;
            const lenHeader = res.headers.get('content-length');
            if (lenHeader && Number.isFinite(Number(lenHeader)) && Number(lenHeader) > 0) {
              bytes += Number(lenHeader);
            } else {
              const blob = await res.clone().blob();
              bytes += blob.size;
            }
          } catch {
            // Skip unreadable entry
          }
        }
      } catch {
        // Skip inaccessible cache bucket
      }
    }
    return { bytes, entries, cacheNames };
  } catch {
    return { bytes: 0, entries: 0, cacheNames: [] };
  }
}

export async function measureTempCache(): Promise<TempCacheStats> {
  const [cacheInfo, localInfo] = await Promise.all([
    measureCacheStorage(),
    Promise.resolve(measureLocalTempKeys()),
  ]);
  return {
    totalBytes: cacheInfo.bytes + localInfo.bytes,
    cacheStorageBytes: cacheInfo.bytes,
    cacheStorageEntries: cacheInfo.entries,
    storageBytes: localInfo.bytes,
    storageKeys: localInfo.keys.length,
  };
}

export async function clearTempCache(): Promise<TempCacheClearResult> {
  const beforeCache = await measureCacheStorage();
  const beforeLocal = measureLocalTempKeys();

  let clearedStorageKeys = 0;
  try {
    for (const key of beforeLocal.keys) {
      localStorage.removeItem(key);
      clearedStorageKeys += 1;
    }
  } catch {
    // Ignore storage removal errors
  }

  let deletedCacheOk = false;
  if (typeof window !== 'undefined' && 'caches' in window && beforeCache.cacheNames.length > 0) {
    try {
      const results = await Promise.all(
        beforeCache.cacheNames.map((name) => caches.delete(name).catch(() => false)),
      );
      deletedCacheOk = results.some(Boolean);
    } catch {
      // Ignore Cache Storage deletion errors
    }
  }

  const remaining = await measureTempCache();
  const freedCacheBytes = deletedCacheOk
    ? Math.max(0, beforeCache.bytes - remaining.cacheStorageBytes)
    : 0;
  const freedStorageBytes = Math.max(0, beforeLocal.bytes - remaining.storageBytes);

  return {
    clearedBytes: freedCacheBytes + freedStorageBytes,
    clearedCacheEntries: deletedCacheOk ? beforeCache.entries : 0,
    clearedStorageKeys,
    remaining,
  };
}
