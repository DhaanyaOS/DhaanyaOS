import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { OwnerStockMovementSkeleton } from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import {
  BusinessCommodity,
  getCommodities,
  getCurrentBusiness,
  getWarehouses,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  peekCachedWarehouses,
  Warehouse,
} from '../../lib/api';
import { getRoleHomeRoute, ROUTES } from '../../lib/routes';
import { StockDirectEntryForm } from './StockDirectEntryForm';

export const OwnerStockMovementPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedWarehousesRes = peekCachedWarehouses();
  const cachedCommoditiesRes = peekCachedCommodities();

  const [businessName, setBusinessName] = useState<string | undefined>(cachedBusiness?.name);
  const [role, setRole] = useState<string | undefined>(cachedBusiness?.role);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehousesRes?.warehouses || []);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(
    cachedCommoditiesRes?.commodities || []
  );
  const [pageLoading, setPageLoading] = useState(
    !(cachedBusiness && cachedWarehousesRes && cachedCommoditiesRes)
  );
  const [pageError, setPageError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    async function loadWorkspace() {
      if (
        !(
          peekCachedCurrentBusiness()?.business &&
          peekCachedWarehouses() &&
          peekCachedCommodities()
        )
      ) {
        setPageLoading(true);
      }
      setPageError(null);
      try {
        const result = await getCurrentBusiness();
        if (!mounted) return;
        if (!result?.hasBusiness || !result.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }

        const businessRole = result.business.role.toUpperCase();
        if (businessRole !== 'OWNER' && businessRole !== 'ADMIN') {
          navigate(getRoleHomeRoute(businessRole), { replace: true });
          return;
        }

        setBusinessName(result.business.name);
        setRole(result.business.role);
        const [warehouseResult, commodityResult] = await Promise.all([
          getWarehouses(),
          getCommodities(),
        ]);
        if (!mounted) return;
        setWarehouses(warehouseResult.warehouses);
        setCommodities(commodityResult.commodities);
      } catch (error) {
        if (mounted) {
          setPageError(error instanceof Error ? error.message : t.stockApprovals.workspaceLoadError);
        }
      } finally {
        if (mounted) setPageLoading(false);
      }
    }

    void loadWorkspace();
    return () => {
      mounted = false;
    };
  }, [navigate, t.stockApprovals.workspaceLoadError]);

  const refreshLookups = useCallback(async () => {
    try {
      const [warehouseResult, commodityResult] = await Promise.all([
        getWarehouses(),
        getCommodities(),
      ]);
      setWarehouses(warehouseResult.warehouses);
      setCommodities(commodityResult.commodities);
    } catch {
      // Preserve existing dropdown options during silent background sync.
    }
  }, []);

  useQueryTagSync(
    ['warehouses', 'commodities'],
    refreshLookups,
    { enabled: Boolean(businessName) }
  );

  return (
    <WorkspaceLayout businessName={businessName} role={role}>
      <div className="space-y-6">
        <PageHeader
          icon={<ArrowLeftRight className="h-6 w-6 text-[#15548A] dark:text-[#E5E7EB]" />}
          title={t.workspace.navStockMovement}
          subtitle={t.stockApprovals.directEntryDescription}
        />
        {pageLoading ? (
          <OwnerStockMovementSkeleton />
        ) : pageError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
            {pageError}
          </div>
        ) : (
          <StockDirectEntryForm
            warehouses={warehouses}
            commodities={commodities}
          />
        )}
      </div>
    </WorkspaceLayout>
  );
};
