import { useEffect, useRef, useState } from 'react';

export const MODAL_EXIT_MS = 170;
export const POPOVER_EXIT_MS = 140;

/**
 * Delays unmounting until the fly-out animation completes so every floating
 * container animates smoothly both entering (`isOpen: true`) and leaving (`isOpen: false`).
 */
export function useAnimatedPresence(isOpen: boolean, exitDurationMs = MODAL_EXIT_MS) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isClosing, setIsClosing] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsClosing(false);
      return;
    }

    if (!shouldRender) {
      setIsClosing(false);
      return;
    }

    setIsClosing(true);
    const timer = window.setTimeout(() => {
      setShouldRender(false);
      setIsClosing(false);
    }, exitDurationMs);

    return () => window.clearTimeout(timer);
  }, [exitDurationMs, isOpen, shouldRender]);

  return { shouldRender, isClosing } as const;
}

/**
 * Keeps the most recent truthy/defined payload alive while a dialog is flying out
 * so clearing parent state on close never blanks out the exiting dialog mid-animation.
 */
export function useActiveSnapshot<T>(value: T | null | undefined, isOpen: boolean): T | null {
  const snapshotRef = useRef<T | null>(isOpen && value != null ? value : null);
  if (isOpen && value !== null && value !== undefined) {
    snapshotRef.current = value;
  }
  return isOpen ? (value ?? null) : (snapshotRef.current ?? value ?? null);
}
