export type BackendStatus = 'online' | 'offline';

type BackendStatusListener = (status: BackendStatus) => void;

const listeners = new Set<BackendStatusListener>();
let latestBackendStatus: BackendStatus | null = null;

/**
 * Returns the last reported backend reachability status, if any.
 */
export function getLatestBackendStatus(): BackendStatus | null {
  return latestBackendStatus;
}

/**
 * Emits a live backend reachability update (triggered by health checks or failed/succeeded API fetches).
 */
export function reportBackendStatus(status: BackendStatus): void {
  const changed = latestBackendStatus !== status;
  latestBackendStatus = status;
  if (!changed) return;
  for (const listener of listeners) {
    listener(status);
  }
}

/**
 * Subscribes to live backend reachability transitions.
 */
export function onBackendStatusChange(listener: BackendStatusListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
