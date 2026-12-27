import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { getCurrentBusiness, peekCachedCurrentBusiness } from '../lib/api';
import { ROUTES, getRoleHomeRoute } from '../lib/routes';
import { onSessionInvalidated } from '../lib/supabase';
import { getSupportSession } from '../lib/supportMode';
import { WorkspaceLoadingScreen } from './ShimmerSkeletons';

const cachedRoleByUser = new Map<string, string>();

onSessionInvalidated(() => {
  cachedRoleByUser.clear();
});

/**
 * Resolves the authenticated user's exact role-based home route (`/{role}/dashboard` or `/onboarding`)
 * before navigating, preventing employees from briefly flashing on `/owner/dashboard`.
 */
export const RoleHomeRedirect: React.FC = () => {
  const { user, session, loading, signOut } = useAuth();
  const { t } = useTranslation();
  const [targetRoute, setTargetRoute] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (loading) return;

    if (!user || !session) {
      cachedRoleByUser.clear();
      setTargetRoute(ROUTES.LOGIN);
      return;
    }

    // Only skip the business fetch if the top navbar & bottom bar identity is already cached
    const supportSession = getSupportSession();
    const cachedBusinessRes = peekCachedCurrentBusiness();
    const cachedRole = cachedRoleByUser.get(user.id);
    if (supportSession && cachedBusinessRes?.hasBusiness && cachedBusinessRes.business) {
      setTargetRoute(ROUTES.OWNER.DASHBOARD);
      return;
    }
    if (!supportSession && cachedBusinessRes?.platformAdmin?.role) {
      cachedRoleByUser.set(user.id, cachedBusinessRes.platformAdmin.role);
      setTargetRoute(getRoleHomeRoute(cachedBusinessRes.platformAdmin.role));
      return;
    }
    if (cachedBusinessRes?.hasBusiness && cachedBusinessRes.business && cachedRole) {
      setTargetRoute(getRoleHomeRoute(cachedRole));
      return;
    }

    let isMounted = true;
    setError(null);
    setTargetRoute(null);

    async function resolveDestination() {
      try {
        const result = await getCurrentBusiness();
        if (!isMounted) return;

        if (result?.isSupportInspection && result.hasBusiness && result.business) {
          setTargetRoute(ROUTES.OWNER.DASHBOARD);
          return;
        }

        if (result?.platformAdmin?.role) {
          cachedRoleByUser.set(user!.id, result.platformAdmin.role);
          setTargetRoute(getRoleHomeRoute(result.platformAdmin.role));
          return;
        }

        if (!result?.hasBusiness || !result.business) {
          if (user!.user_metadata?.auth_type === 'EMPLOYEE_PHONE') {
            cachedRoleByUser.set(user!.id, 'EMPLOYEE');
            setTargetRoute(ROUTES.EMPLOYEE.STOCK_MOVEMENT);
            return;
          }
          setTargetRoute(ROUTES.ONBOARDING);
          return;
        }

        const role = (result.business.role || '').trim().toUpperCase();
        if (role) {
          cachedRoleByUser.set(user!.id, role);
        }
        setTargetRoute(getRoleHomeRoute(role));
      } catch (err) {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : 'Failed to resolve workspace route.');
      }
    }

    void resolveDestination();

    return () => {
      isMounted = false;
    };
  }, [user, session, loading, retryTick]);

  if (!loading && (!user || !session)) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  if (targetRoute) {
    return <Navigate to={targetRoute} replace />;
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-[#202B36] dark:text-[#ECEEF2]">{error}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryTick((prev) => prev + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.workspace.retryButton}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cachedRoleByUser.clear();
                void signOut();
              }}
              className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold border border-[#E5E9EF] dark:border-[#2A2F38] text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <WorkspaceLoadingScreen label={t.workspace.loadingWorkspace} />;
};
