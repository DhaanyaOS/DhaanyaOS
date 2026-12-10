import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { getCurrentBusiness } from '../lib/api';
import { ROUTES, getRoleHomeRoute } from '../lib/routes';
import { onSessionInvalidated } from '../lib/supabase';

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

    // Fast path for phone-authenticated employees or cached role in this session
    if (user.user_metadata?.auth_type === 'EMPLOYEE_PHONE') {
      cachedRoleByUser.set(user.id, 'EMPLOYEE');
      setTargetRoute(ROUTES.EMPLOYEE.DASHBOARD);
      return;
    }

    const cachedRole = cachedRoleByUser.get(user.id);
    if (cachedRole) {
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

        if (!result?.hasBusiness || !result.business) {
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
      <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 text-center space-y-4 shadow-xs">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <p className="text-sm font-medium text-[#202B36] dark:text-[#F3F4F6]">{error}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setRetryTick((prev) => prev + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => {
                cachedRoleByUser.clear();
                void signOut();
              }}
              className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold border border-[#E5E9EF] dark:border-[#374151] text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] transition-colors"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] flex flex-col items-center justify-center p-4">
      <div className="flex flex-col items-center gap-3">
        <div className="p-2 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl shadow-xs">
          <Loader2 className="w-8 h-8 text-[#15548A] dark:text-[#258DB1] animate-spin" />
        </div>
        <span className="text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#AAB5C2]">
          Loading workspace...
        </span>
      </div>
    </div>
  );
};
