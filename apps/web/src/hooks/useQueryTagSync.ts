import { useEffect, useRef } from 'react';
import {
  markQueryTagsStale,
  subscribeQueryInvalidation,
  type QueryTag,
} from '../lib/queryCache';

export interface UseQueryTagSyncOptions {
  enabled?: boolean;
  pollIntervalMs?: number;
  debounceMs?: number;
}

/**
 * Subscribes an active page/section to live cache invalidations (same-tab and
 * cross-tab via BroadcastChannel/localStorage) plus optional background polling
 * while the browser tab is visible, so mounted views stay in sync automatically
 * without manual page switching or refreshes.
 */
export function useQueryTagSync(
  tags: QueryTag[],
  onRefresh: () => void | Promise<void>,
  options?: UseQueryTagSyncOptions
): void {
  const enabled = options?.enabled ?? true;
  const pollIntervalMs = options?.pollIntervalMs;
  const debounceMs = options?.debounceMs ?? 150;

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const tagsKey = tags.join('|');

  useEffect(() => {
    if (!enabled || tagsRef.current.length === 0) return;

    let timerId: number | null = null;

    const triggerRefresh = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      timerId = window.setTimeout(() => {
        timerId = null;
        void onRefreshRef.current();
      }, debounceMs);
    };

    const unsubscribe = subscribeQueryInvalidation(tagsRef.current, triggerRefresh);

    let pollId: number | null = null;
    if (pollIntervalMs && pollIntervalMs > 0) {
      pollId = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
          return;
        }
        // Mark watched tags stale so visible-tab polling checks for remote/other-device changes
        markQueryTagsStale(...tagsRef.current);
        void onRefreshRef.current();
      }, pollIntervalMs);
    }

    return () => {
      unsubscribe();
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      if (pollId !== null) {
        window.clearInterval(pollId);
      }
    };
  }, [enabled, tagsKey, pollIntervalMs, debounceMs]);
}
