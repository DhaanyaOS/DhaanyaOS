import { RefObject, useEffect, useRef } from 'react';

interface UseAutoLoadMoreOptions {
  enabled: boolean;
  isLoading: boolean;
  onLoadMore: () => void;
  rootRef?: RefObject<HTMLElement | null>;
  rootMargin?: string;
}

/**
 * Triggers `onLoadMore` automatically via IntersectionObserver when the sentinel element
 * approaches the visible area of `rootRef` (or viewport when omitted).
 */
export function useAutoLoadMore({
  enabled,
  isLoading,
  onLoadMore,
  rootRef,
  rootMargin = '140px',
}: UseAutoLoadMoreOptions): RefObject<HTMLDivElement | null> {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;
  const triggeredForCycleRef = useRef(false);

  useEffect(() => {
    if (!isLoading) {
      triggeredForCycleRef.current = false;
    }
  }, [isLoading, enabled]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!enabled || isLoading || !sentinel) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting || triggeredForCycleRef.current) return;
        triggeredForCycleRef.current = true;
        onLoadMoreRef.current();
      },
      {
        root: rootRef?.current ?? null,
        rootMargin,
        threshold: 0.01,
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [enabled, isLoading, rootRef, rootMargin]);

  return sentinelRef;
}
