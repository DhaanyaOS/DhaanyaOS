import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useTranslation } from '../i18n/LanguageContext';
import { getCurrentBusiness, peekCachedCurrentBusiness } from '../lib/api';
import { ROUTES, getRoleHomeRoute } from '../lib/routes';
import { WorkspaceLoadingScreen } from './ShimmerSkeletons';

interface AdminRouteGuardProps {
  requireSuperAdmin?: boolean;
  children: React.ReactNode;
}

/**
 * Guards /admin/* routes so client users (OWNER / EMPLOYEE) are redirected to their workspace,
 * and PLATFORM_ADMIN users attempting SUPER_ADMIN-only routes redirect cleanly to /admin/dashboard.
 */
export const AdminRouteGuard: React.FC<AdminRouteGuardProps> = ({
  requireSuperAdmin = false,
  children,
}) => {
  const { user, session, loading } = useAuth();
  const { t } = useTranslation();

  const cached = peekCachedCurrentBusiness();
  const cachedAdminRole = cached?.platformAdmin?.role ?? null;
  const cachedFallbackRoute = cached?.hasBusiness
    ? getRoleHomeRoute(cached.business?.role)
    : cached && !cached.hasBusiness && !cached.platformAdmin
      ? ROUTES.ONBOARDING
      : null;

  const [checking, setChecking] = useState<boolean>(!cached);
  const [adminRole, setAdminRole] = useState<'SUPER_ADMIN' | 'PLATFORM_ADMIN' | null>(
    cachedAdminRole
  );
  const [redirectTo, setRedirectTo] = useState<string | null>(
    cached && !cachedAdminRole ? cachedFallbackRoute : null
  );

  useEffect(() => {
    if (loading || !user || !session) return;

    let active = true;
    if (!cached) {
      setChecking(true);
    }

    getCurrentBusiness()
      .then((res) => {
        if (!active) return;
        if (res?.platformAdmin?.role) {
          setAdminRole(res.platformAdmin.role);
          setRedirectTo(null);
        } else if (res?.hasBusiness && res.business?.role) {
          setAdminRole(null);
          setRedirectTo(getRoleHomeRoute(res.business.role));
        } else if (user.user_metadata?.auth_type === 'EMPLOYEE_PHONE') {
          setAdminRole(null);
          setRedirectTo(ROUTES.EMPLOYEE.STOCK_MOVEMENT);
        } else {
          setAdminRole(null);
          setRedirectTo(ROUTES.ONBOARDING);
        }
      })
      .catch(() => {
        if (!active) return;
        if (!cachedAdminRole) {
          setRedirectTo(ROUTES.LOGIN);
        }
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [cached, cachedAdminRole, loading, session, user]);

  if (loading || checking) {
    return <WorkspaceLoadingScreen label={t.workspace.verifyingSession} />;
  }

  if (!user || !session) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  if (!adminRole) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  if (requireSuperAdmin && adminRole !== 'SUPER_ADMIN') {
    return <Navigate to={ROUTES.ADMIN.DASHBOARD} replace />;
  }

  return <>{children}</>;
};
