export type QueryTag =
  | 'business'
  | 'preferences'
  | 'warehouses'
  | 'employees'
  | 'commodities'
  | 'stock:overview'
  | 'stock:submissions'
  | 'stock:history'
  | 'stock:reports';

interface CacheEntry<T = unknown> {
  data: T;
  updatedAt: number;
  invalidated: boolean;
  tags: QueryTag[];
}

export interface CachedFetchOptions {
  tags: QueryTag[];
  staleTimeMs: number;
  forceRefresh?: boolean;
}

const MAX_CACHE_ENTRIES = 250;
const VISIBILITY_REVALIDATE_THRESHOLD_MS = 15_000;

const queryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let activeUserScope = 'anon';
let lastHiddenAt: number | null = null;

function buildScopedKey(key: string): string {
  return `${activeUserScope}::${key}`;
}

function pruneOldestIfNeeded(): void {
  while (queryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = queryCache.keys().next().value;
    if (!oldestKey) break;
    queryCache.delete(oldestKey);
  }
}

/**
 * Sets the active authenticated user scope for the in-memory query cache.
 * Clears previous entries whenever the user signs out or switches accounts.
 */
export function setQueryCacheUser(userId: string | null | undefined): void {
  const nextScope = userId ? userId : 'anon';
  if (nextScope !== activeUserScope) {
    activeUserScope = nextScope;
    clearQueryCache();
  }
}

/**
 * Clears all cached query data and in-flight request tracking.
 */
export function clearQueryCache(): void {
  queryCache.clear();
  inFlightRequests.clear();
}

/**
 * Synchronously reads cached data (even if marked stale/invalidated) so pages can
 * render existing data immediately without flashing shimmer skeletons.
 */
export function peekQueryCache<T>(key: string): T | undefined {
  const scopedKey = buildScopedKey(key);
  const entry = queryCache.get(scopedKey);
  return entry ? (entry.data as T) : undefined;
}

/**
 * Returns true if cached data exists, was not invalidated, and is within `staleTimeMs`.
 */
export function isQueryFresh(key: string, staleTimeMs: number): boolean {
  const scopedKey = buildScopedKey(key);
  const entry = queryCache.get(scopedKey);
  if (!entry || entry.invalidated) return false;
  return Date.now() - entry.updatedAt < staleTimeMs;
}

/**
 * Marks all cached queries matching any of the given tags as invalidated.
 * Keeps existing cached payloads available for instant SWR display while ensuring
 * the next read/revalidation pulls updated data from the backend.
 */
export function invalidateQueryTags(...tags: QueryTag[]): void {
  if (tags.length === 0) return;
  const tagSet = new Set<QueryTag>(tags);
  for (const entry of queryCache.values()) {
    if (entry.tags.some((t) => tagSet.has(t))) {
      entry.invalidated = true;
    }
  }
}

/**
 * Executes a cached, deduplicated GET fetch following Stale-While-Revalidate semantics.
 */
export async function fetchWithSwrCache<T>(
  key: string,
  fetcher: () => Promise<T>,
  options: CachedFetchOptions
): Promise<T> {
  const scopedKey = buildScopedKey(key);
  const { tags, staleTimeMs, forceRefresh = false } = options;

  if (!forceRefresh && isQueryFresh(key, staleTimeMs)) {
    return queryCache.get(scopedKey)!.data as T;
  }

  const existingPromise = inFlightRequests.get(scopedKey) as Promise<T> | undefined;
  if (existingPromise && !forceRefresh) {
    return existingPromise;
  }

  const requestPromise = (async () => {
    const freshData = await fetcher();
    // Only cache if user scope didn't change while request was in flight
    if (scopedKey.startsWith(`${activeUserScope}::`)) {
      pruneOldestIfNeeded();
      // Refresh insertion order for basic LRU eviction
      queryCache.delete(scopedKey);
      queryCache.set(scopedKey, {
        data: freshData,
        updatedAt: Date.now(),
        invalidated: false,
        tags,
      });
    }
    return freshData;
  })().finally(() => {
    if (inFlightRequests.get(scopedKey) === requestPromise) {
      inFlightRequests.delete(scopedKey);
    }
  });

  inFlightRequests.set(scopedKey, requestPromise);
  return requestPromise;
}

// Mark transactional queries stale when user returns to the tab after being away >15s
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      lastHiddenAt = Date.now();
    } else if (document.visibilityState === 'visible' && lastHiddenAt !== null) {
      const hiddenDuration = Date.now() - lastHiddenAt;
      lastHiddenAt = null;
      if (hiddenDuration >= VISIBILITY_REVALIDATE_THRESHOLD_MS) {
        invalidateQueryTags(
          'stock:overview',
          'stock:submissions',
          'stock:history',
          'stock:reports'
        );
      }
    }
  });
}
