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

type InvalidationListener = (invalidatedTags: Set<QueryTag>) => void;

interface CrossTabInvalidateMessage {
  type: 'invalidate';
  userScope: string;
  tags: QueryTag[];
  senderId: string;
  ts: number;
}

const MAX_CACHE_ENTRIES = 250;
const VISIBILITY_REVALIDATE_THRESHOLD_MS = 5_000;
const BROADCAST_CHANNEL_NAME = 'dhaanyaos_query_sync';
const STORAGE_SYNC_KEY = 'dhaanyaos_query_sync_event';
const TAB_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const queryCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const invalidationListeners = new Set<InvalidationListener>();
let activeUserScope = 'anon';
let lastHiddenAt: number | null = null;

const syncChannel: BroadcastChannel | null =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BROADCAST_CHANNEL_NAME) : null;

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
 * Marks cached queries matching any of the given tags as stale without
 * broadcasting cross-tab or triggering listener callbacks.
 */
export function markQueryTagsStale(...tags: QueryTag[]): void {
  if (tags.length === 0) return;
  const tagSet = new Set<QueryTag>(tags);
  for (const entry of queryCache.values()) {
    if (entry.tags.some((t) => tagSet.has(t))) {
      entry.invalidated = true;
    }
  }
}

function applyInvalidationLocally(tags: QueryTag[]): void {
  if (tags.length === 0) return;
  markQueryTagsStale(...tags);
  const tagSet = new Set<QueryTag>(tags);
  for (const listener of invalidationListeners) {
    try {
      listener(tagSet);
    } catch {
      // Isolate listener errors so one page cannot block others
    }
  }
}

function broadcastInvalidation(tags: QueryTag[]): void {
  if (tags.length === 0 || typeof window === 'undefined') return;
  const payload: CrossTabInvalidateMessage = {
    type: 'invalidate',
    userScope: activeUserScope,
    tags,
    senderId: TAB_INSTANCE_ID,
    ts: Date.now(),
  };

  if (syncChannel) {
    try {
      syncChannel.postMessage(payload);
    } catch {
      // Ignore closed-channel errors
    }
  }

  // Fallback for browsers or contexts without BroadcastChannel
  try {
    window.localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota/disabled errors
  }
}

function handleCrossTabMessage(payload: CrossTabInvalidateMessage | null | undefined): void {
  if (
    !payload ||
    payload.type !== 'invalidate' ||
    payload.senderId === TAB_INSTANCE_ID ||
    payload.userScope !== activeUserScope ||
    !Array.isArray(payload.tags)
  ) {
    return;
  }
  applyInvalidationLocally(payload.tags);
}

if (syncChannel) {
  syncChannel.onmessage = (event: MessageEvent<CrossTabInvalidateMessage>) => {
    handleCrossTabMessage(event.data);
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_SYNC_KEY || !event.newValue) return;
    try {
      handleCrossTabMessage(JSON.parse(event.newValue) as CrossTabInvalidateMessage);
    } catch {
      // Ignore malformed storage sync payloads
    }
  });
}

/**
 * Subscribe to cache invalidation events (from this tab, another open tab, or visibility return).
 */
export function subscribeQueryInvalidation(
  tags: QueryTag[],
  onInvalidate: () => void
): () => void {
  const watched = new Set<QueryTag>(tags);
  const listener: InvalidationListener = (invalidatedTags) => {
    for (const tag of watched) {
      if (invalidatedTags.has(tag)) {
        onInvalidate();
        return;
      }
    }
  };
  invalidationListeners.add(listener);
  return () => {
    invalidationListeners.delete(listener);
  };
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
 * Marks all cached queries matching any of the given tags as invalidated in this tab
 * and notifies all other open browser tabs in the same portal session immediately.
 */
export function invalidateQueryTags(...tags: QueryTag[]): void {
  if (tags.length === 0) return;
  applyInvalidationLocally(tags);
  broadcastInvalidation(tags);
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

// Revalidate transactional views automatically when returning to a hidden tab after >= 5s
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      lastHiddenAt = Date.now();
    } else if (document.visibilityState === 'visible' && lastHiddenAt !== null) {
      const hiddenDuration = Date.now() - lastHiddenAt;
      lastHiddenAt = null;
      if (hiddenDuration >= VISIBILITY_REVALIDATE_THRESHOLD_MS) {
        applyInvalidationLocally([
          'stock:overview',
          'stock:submissions',
          'stock:history',
          'stock:reports',
        ]);
      }
    }
  });
}
