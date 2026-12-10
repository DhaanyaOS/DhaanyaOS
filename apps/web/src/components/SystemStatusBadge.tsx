import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { checkSystemHealth } from '../lib/api';
import { useTranslation } from '../i18n/LanguageContext';

type SystemStatus = 'online' | 'offline';

const ONLINE_POLL_INTERVAL_MS = 60_000;
const OFFLINE_POLL_INTERVAL_MS = 15_000;
const HEALTH_REQUEST_TIMEOUT_MS = 8_000;
const INITIAL_OFFLINE_GRACE_MS = 1_200;

// Persist last known status across route transitions so the header pill does not flicker.
let cachedSystemStatus: SystemStatus | null = null;

/**
 * Header pill showing whether the backend API is awake (System Online) or sleeping/unreachable (System Offline).
 */
export const SystemStatusBadge: React.FC = () => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<SystemStatus>(() => cachedSystemStatus ?? 'online');
  const [isChecking, setIsChecking] = useState(false);
  const inFlightControllerRef = useRef<AbortController | null>(null);

  const runHealthCheck = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      cachedSystemStatus = 'offline';
      setStatus('offline');
      return;
    }

    inFlightControllerRef.current?.abort();
    const controller = new AbortController();
    inFlightControllerRef.current = controller;

    setIsChecking(true);

    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, HEALTH_REQUEST_TIMEOUT_MS);

    // If no prior check has completed yet and the backend is slow/sleeping, show System Offline promptly.
    const graceId =
      cachedSystemStatus === null
        ? window.setTimeout(() => {
            if (!controller.signal.aborted && cachedSystemStatus === null) {
              setStatus('offline');
            }
          }, INITIAL_OFFLINE_GRACE_MS)
        : null;

    try {
      const isHealthy = await checkSystemHealth(controller.signal);
      if (controller.signal.aborted && !isHealthy) {
        if (inFlightControllerRef.current === controller) {
          cachedSystemStatus = 'offline';
          setStatus('offline');
        }
        return;
      }

      const nextStatus: SystemStatus = isHealthy ? 'online' : 'offline';
      cachedSystemStatus = nextStatus;
      setStatus(nextStatus);
    } finally {
      window.clearTimeout(timeoutId);
      if (graceId !== null) {
        window.clearTimeout(graceId);
      }
      if (inFlightControllerRef.current === controller) {
        inFlightControllerRef.current = null;
        setIsChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    void runHealthCheck();

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void runHealthCheck();
      }
    };

    const handleBrowserOffline = () => {
      cachedSystemStatus = 'offline';
      setStatus('offline');
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('offline', handleBrowserOffline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('offline', handleBrowserOffline);
      inFlightControllerRef.current?.abort();
    };
  }, [runHealthCheck]);

  useEffect(() => {
    const intervalMs =
      status === 'offline' ? OFFLINE_POLL_INTERVAL_MS : ONLINE_POLL_INTERVAL_MS;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runHealthCheck();
      }
    }, intervalMs);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [runHealthCheck, status]);

  const isOnline = status === 'online';
  const label = isOnline ? t.workspace.systemOnline : t.workspace.systemOffline;
  const tooltip = isOnline ? t.workspace.systemOnlineHint : t.workspace.systemOfflineHint;

  return (
    <button
      type="button"
      onClick={() => void runHealthCheck()}
      title={tooltip}
      aria-label={`${label}. ${tooltip}`}
      className={`inline-flex items-center gap-1.5 px-2 lg:px-2.5 py-1 rounded-full border text-[11px] lg:text-xs font-semibold transition-colors focus:outline-hidden focus:ring-2 ${
        isOnline
          ? 'bg-[#15548A]/8 dark:bg-[#258DB1]/15 border-[#15548A]/25 dark:border-[#38BDF8]/30 text-[#15548A] dark:text-[#38BDF8] hover:bg-[#15548A]/14 dark:hover:bg-[#258DB1]/25 focus:ring-[#15548A]/30'
          : 'bg-[#F4B51B]/12 dark:bg-[#F4B51B]/15 border-[#F4B51B]/45 dark:border-[#F4B51B]/40 text-[#9A6700] dark:text-[#F4B51B] hover:bg-[#F4B51B]/20 dark:hover:bg-[#F4B51B]/25 focus:ring-[#F4B51B]/30'
      }`}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {isOnline && (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#258DB1] dark:bg-[#38BDF8] opacity-60" />
        )}
        <span
          className={`relative inline-flex rounded-full h-2 w-2 ${
            isOnline ? 'bg-[#15548A] dark:bg-[#38BDF8]' : 'bg-[#F4B51B]'
          }`}
        />
      </span>
      <span className="whitespace-nowrap">{label}</span>
      {isChecking && (
        <RefreshCw className="w-3 h-3 animate-spin opacity-75 shrink-0" aria-hidden="true" />
      )}
    </button>
  );
};
