const MAX_ENTRIES = 500;
const entries = new Map();
const inFlight = new Map();

async function withLocationCache(namespace, key, ttlMs, load) {
    const cacheKey = `${namespace}:${key}`;
    const cached = entries.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        // Refresh insertion order for a small bounded LRU cache.
        entries.delete(cacheKey);
        entries.set(cacheKey, cached);
        return cached.value;
    }
    if (cached) entries.delete(cacheKey);
    if (inFlight.has(cacheKey)) return inFlight.get(cacheKey);

    const pending = Promise.resolve().then(load).then(value => {
        if (value !== null && value !== undefined) {
            entries.set(cacheKey, { value, expiresAt: Date.now() + ttlMs });
            while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
        }
        return value;
    }).finally(() => inFlight.delete(cacheKey));

    inFlight.set(cacheKey, pending);
    return pending;
}

function clearLocationCache() {
    entries.clear();
    inFlight.clear();
}

module.exports = { withLocationCache, clearLocationCache };
