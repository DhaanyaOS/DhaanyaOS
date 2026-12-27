import { useEffect, useState } from 'react';
import { clearQueryCache } from './queryCache';

export interface SupportInspectionSession {
  businessId: string;
  businessName: string;
  grantId: string;
  expiresAt: string;
  startedAt: string;
}

const SUPPORT_SESSION_KEY = 'dhaanyaos_support_inspection_session';
const SUPPORT_NOTICE_KEY = 'dhaanyaos_support_termination_notice';
const SUPPORT_SESSION_EVENT = 'dhaanyaos:support-session-changed';
const OWNER_CONSENT_EVENT = 'dhaanyaos:owner-consent-changed';

export function getSupportSession(): SupportInspectionSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SUPPORT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SupportInspectionSession;
    if (!parsed?.businessId || !parsed?.expiresAt) {
      window.sessionStorage.removeItem(SUPPORT_SESSION_KEY);
      return null;
    }
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      window.sessionStorage.removeItem(SUPPORT_SESSION_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setSupportSession(session: SupportInspectionSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SUPPORT_SESSION_KEY, JSON.stringify(session));
    window.sessionStorage.removeItem(SUPPORT_NOTICE_KEY);
  } catch {
    // Ignore storage quota errors
  }
  clearQueryCache();
  window.dispatchEvent(new Event(SUPPORT_SESSION_EVENT));
}

export function clearSupportSession(terminationNotice?: string | null): void {
  if (typeof window === 'undefined') return;
  const hadSession = Boolean(window.sessionStorage.getItem(SUPPORT_SESSION_KEY));
  try {
    window.sessionStorage.removeItem(SUPPORT_SESSION_KEY);
    if (terminationNotice) {
      window.sessionStorage.setItem(SUPPORT_NOTICE_KEY, terminationNotice);
    }
  } catch {
    // Ignore storage errors
  }
  if (hadSession) {
    clearQueryCache();
    window.dispatchEvent(new Event(SUPPORT_SESSION_EVENT));
  }
}

export function consumeSupportTerminationNotice(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const notice = window.sessionStorage.getItem(SUPPORT_NOTICE_KEY);
    if (notice) {
      window.sessionStorage.removeItem(SUPPORT_NOTICE_KEY);
      return notice;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function notifyOwnerConsentChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(OWNER_CONSENT_EVENT));
}

export function subscribeOwnerConsentChanged(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(OWNER_CONSENT_EVENT, listener);
  return () => {
    window.removeEventListener(OWNER_CONSENT_EVENT, listener);
  };
}

export function formatSupportExpiryIst(isoString: string): string {
  try {
    return `${new Date(isoString).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    })} IST`;
  } catch {
    return isoString;
  }
}

/**
 * Reactive hook exposing whether the current workspace is running inside a
 * Consented Read-Only Support View session.
 */
export function useSupportView(): {
  supportSession: SupportInspectionSession | null;
  isSupportView: boolean;
} {
  const [supportSession, setState] = useState<SupportInspectionSession | null>(() =>
    getSupportSession()
  );

  useEffect(() => {
    const sync = () => {
      setState(getSupportSession());
    };
    window.addEventListener(SUPPORT_SESSION_EVENT, sync);
    return () => {
      window.removeEventListener(SUPPORT_SESSION_EVENT, sync);
    };
  }, []);

  return {
    supportSession,
    isSupportView: Boolean(supportSession),
  };
}
