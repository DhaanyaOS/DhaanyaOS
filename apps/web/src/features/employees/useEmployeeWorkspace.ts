import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  BusinessData,
  getCurrentBusiness,
  peekCachedCurrentBusiness,
  StockSubmissionStatus,
  StockTransactionSubmissionItem,
} from '../../lib/api';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { resolveItemWeights } from '../stock/stock-weights';

/**
 * Formats a kilogram quantity as tonnes to 3 decimal places with locale grouping.
 */
export function formatStockTonnes(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${(safe / 1000).toLocaleString(undefined, {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })} T`;
}

/**
 * Returns the effective weight in kilograms (Actual Weight when provided, otherwise Estimated Weight)
 * for a submission line item.
 */
export function computeSubmissionItemKg(item: StockTransactionSubmissionItem): number {
  return resolveItemWeights(item).effectiveWeightKg;
}

/**
 * Returns Tailwind classes for a stock submission status pill.
 */
export function getSubmissionStatusClasses(status: StockSubmissionStatus): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
    case 'APPROVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
    case 'REJECTED':
      return 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200';
    case 'WITHDRAWN':
      return 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
  }
}

let cachedEmployeeBusiness: { userId: string; business: BusinessData } | null = null;

/**
 * Ensures the authenticated user holds an active EMPLOYEE membership and redirects otherwise.
 * Reuses the verified employee business across page transitions for the same user to avoid
 * sequential waterfall delays while still revalidating in the background.
 */
export function useEmployeeAccess() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const cachedApiBusinessRes = peekCachedCurrentBusiness();
  const cachedApiEmployeeBusiness =
    user?.id &&
    cachedApiBusinessRes?.hasBusiness &&
    cachedApiBusinessRes.business &&
    (cachedApiBusinessRes.business.role || '').toUpperCase() === 'EMPLOYEE'
      ? cachedApiBusinessRes.business
      : null;

  const cachedForCurrentUser =
    (user?.id && cachedEmployeeBusiness?.userId === user.id
      ? cachedEmployeeBusiness.business
      : null) || cachedApiEmployeeBusiness;

  const [isLoading, setIsLoading] = useState(!cachedForCurrentUser);
  const [business, setBusiness] = useState<BusinessData | null>(cachedForCurrentUser);
  const [error, setError] = useState<string | null>(null);

  const verifyAccess = useCallback(async (): Promise<BusinessData | null> => {
    if (!user?.id) {
      cachedEmployeeBusiness = null;
      return null;
    }

    const latestApiRes = peekCachedCurrentBusiness();
    const hasCached =
      cachedEmployeeBusiness?.userId === user.id ||
      Boolean(
        latestApiRes?.hasBusiness &&
          latestApiRes.business &&
          (latestApiRes.business.role || '').toUpperCase() === 'EMPLOYEE'
      );
    if (!hasCached) {
      setIsLoading(true);
    }
    setError(null);

    try {
      const res = await getCurrentBusiness();
      if (!res?.hasBusiness || !res.business) {
        cachedEmployeeBusiness = null;
        navigate(ROUTES.ONBOARDING, { replace: true });
        return null;
      }

      const role = (res.business.role || '').toUpperCase();
      if (role === 'OWNER' || role === 'ADMIN') {
        cachedEmployeeBusiness = null;
        navigate(getRoleHomeRoute(role), { replace: true });
        return null;
      }

      if (role !== 'EMPLOYEE') {
        cachedEmployeeBusiness = null;
        setBusiness(null);
        setError('Active EMPLOYEE membership is required for this page.');
        return null;
      }

      cachedEmployeeBusiness = { userId: user.id, business: res.business };
      setBusiness(res.business);
      return res.business;
    } catch (err) {
      if (!hasCached) {
        setError(err instanceof Error ? err.message : t.auth.genericError);
      }
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [navigate, t.auth.genericError, user?.id]);

  useEffect(() => {
    void verifyAccess();
  }, [verifyAccess]);

  return {
    user,
    business,
    isAccessLoading: isLoading,
    accessError: error,
    retryAccess: verifyAccess,
  };
}
