/**
 * Tiny in-memory TTL cache with request coalescing.
 *
 * With 500,000 people refreshing the seat map, the database must not see one query per
 * request. Here, at most ONE query per key per TTL window runs per server instance, and
 * everyone arriving while it is in flight shares the same promise.
 *
 * The cache is only used for READS. Writes never trust it: they are conditional updates
 * against MongoDB, so a slightly stale map can never cause a double sale.
 */
const store = new Map(); // key -> { value, expiresAt, promise }

export async function cached(key, ttlMs, loader) {
  const now = Date.now();
  const entry = store.get(key);

  if (entry?.value !== undefined && entry.expiresAt > now) return entry.value;
  if (entry?.promise) return entry.promise;

  const promise = loader()
    .then((value) => {
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .catch((err) => {
      store.delete(key);
      throw err;
    });

  store.set(key, { ...(entry || {}), promise });
  return promise;
}

export function clearCache() {
  store.clear();
}
