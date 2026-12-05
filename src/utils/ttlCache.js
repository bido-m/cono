const MAX_CACHE_ENTRIES = 500;
const store = new Map();

export const getCache = (key) => {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
};

export const setCache = (key, value, ttlMs = 45_000) => {
  if (store.size >= MAX_CACHE_ENTRIES && !store.has(key)) {
    const oldestKey = store.keys().next().value;
    store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
};

export const delCacheByPrefix = (prefix) => {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
};

export const withCache = async (key, ttlMs, loader) => {
  const cached = getCache(key);
  if (cached !== undefined) return cached;
  const fresh = await loader();
  return setCache(key, fresh, ttlMs);
};

export const clearAllCache = () => store.clear();
