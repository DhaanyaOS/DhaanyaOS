import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Clock,
  Hash,
  MapPin,
  Package,
  RefreshCw,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { WarehouseStockDonut } from '../../components/WarehouseStockDonut';
import { WarehouseCardsSkeleton } from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import {
  getStockOverview,
  peekCachedStockOverview,
  WarehouseStockSummary,
} from '../../lib/api';
import { useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeWarehousesPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const { business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const cachedOverview = peekCachedStockOverview();
  const [warehouses, setWarehouses] = useState<WarehouseStockSummary[]>(
    cachedOverview?.warehouseSummary || []
  );
  const [hasLoadedData, setHasLoadedData] = useState(Boolean(cachedOverview));
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const loadWarehouses = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (!silent && (forceRefresh || !peekCachedStockOverview())) {
        setIsLoadingData(true);
      }
      if (!silent) {
        setDataError(null);
      }
      try {
        const overview = await getStockOverview({ forceRefresh });
        setWarehouses(overview.warehouseSummary || []);
        setDataError(null);
      } catch (err) {
        if (!silent) {
          setDataError(err instanceof Error ? err.message : t.auth.genericError);
        }
      } finally {
        if (!silent) {
          setIsLoadingData(false);
        }
        setHasLoadedData(true);
      }
    },
    [t.auth.genericError]
  );

  useEffect(() => {
    if (!business) return;
    void loadWarehouses(false);
  }, [business, loadWarehouses]);

  useQueryTagSync(
    ['stock:overview', 'warehouses'],
    () => loadWarehouses(false, true),
    { enabled: Boolean(business), pollIntervalMs: 20_000 }
  );

  const isLoading = isAccessLoading || (!hasLoadedData && !dataError && !accessError);
  const combinedError = accessError || dataError;

  const headerIcon = useMemo(
    () => <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerBadge = useMemo(
    () =>
      !isLoading && !combinedError ? (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
          {warehouses.length}
        </span>
      ) : null,
    [combinedError, isLoading, warehouses.length]
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadWarehouses(true);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadWarehouses]);

  const handleRetry = useCallback(async () => {
    setIsRetrying(true);
    try {
      if (accessError) await retryAccess();
      else await loadWarehouses(true);
    } finally {
      setIsRetrying(false);
    }
  }, [accessError, loadWarehouses, retryAccess]);

  const headerActions = useMemo(
    () =>
      !combinedError ? (
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing || isLoadingData || isAccessLoading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2] hover:border-[#15548A] dark:hover:border-[#525B6B] transition-colors disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing || isLoadingData || isAccessLoading ? 'animate-spin' : ''}`}
          />
          <span>
            {isRefreshing ? t.workspace.refreshingButton : t.workspace.refreshButton}
          </span>
        </button>
      ) : null,
    [
      combinedError,
      handleRefresh,
      isAccessLoading,
      isLoadingData,
      isRefreshing,
      t.workspace.refreshButton,
      t.workspace.refreshingButton,
    ]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={portal.myWarehousesTitle}
          badge={headerBadge}
          subtitle={portal.myWarehousesSubtitle}
          actions={headerActions}
        />

        {isLoading ? (
          <WarehouseCardsSkeleton count={3} columns="triple" showEditAction={false} />
        ) : combinedError ? (
          <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-8 shadow-xs space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-red-800 dark:text-red-200">
                  {t.employeeHome.loadErrorTitle}
                </p>
                <p>{combinedError}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={isRetrying}
              onClick={() => void handleRetry()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isRetrying ? t.workspace.retryingButton : t.employeeHome.retryButton}</span>
            </button>
          </div>
        ) : (
          <>

          {warehouses.length === 0 ? (
            <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-[#D4A039]">
                <Clock className="w-7 h-7" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {t.employeeHome.pendingWarehouseTitle}
                </h2>
                <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                  {t.employeeHome.pendingWarehouseDesc}
                </p>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 items-start gap-4">
              {warehouses.map((wh) => {
                const isActive = (wh.status || '').toUpperCase() === 'ACTIVE';
                const locationParts = [wh.city, wh.state].filter(Boolean);
                const locationText =
                  locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;
                const visibleLimit = 3;
                const visibleCommodities = wh.commodities.slice(0, visibleLimit);
                const extraCount = wh.commodities.length - visibleLimit;

                return (
                  <div
                    key={wh.id}
                    className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] hover:border-[#15548A] dark:hover:border-[#525B6B] rounded-2xl p-5 sm:p-6 shadow-xs hover:shadow-md flex flex-col gap-4 transition-all duration-150"
                  >
                    <Link
                      to={`/employee/warehouses/${encodeURIComponent(wh.id)}`}
                      className="group space-y-3 block focus:outline-hidden"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#E5E7EB]">
                          <Hash className="w-3 h-3" />
                          <span>{wh.warehouseCode}</span>
                        </span>

                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>{isActive ? t.warehouses.statusActive : wh.status}</span>
                        </span>
                      </div>

                      <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2] group-hover:text-[#15548A] dark:group-hover:text-[#38BDF8] transition-colors truncate">
                        {wh.name}
                      </h2>

                      <WarehouseStockDonut
                        storedKg={wh.totalStockKg}
                        totalCapacityKg={wh.totalCapacityKg}
                        size="sm"
                      />

                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 font-medium">
                        <Package className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />
                        <span className="truncate">
                          {wh.storageFocus || t.warehouses.generalStorage}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                          <span className="font-medium text-[#202B36] dark:text-[#ECEEF2] truncate">
                            {locationText}
                          </span>
                        </div>
                        {wh.address && <p className="pl-5 text-[11px] line-clamp-2">{wh.address}</p>}
                      </div>

                      <div className="pt-2 border-t border-[#E5E9EF]/70 dark:border-[#2A2F38]/70 space-y-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                          <span>{t.warehouses.assignedCommoditiesLabel}</span>
                        </span>
                        {wh.commodities.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {visibleCommodities.map((comm) => (
                              <span
                                key={comm.commodityId}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[11px] font-semibold text-[#202B36] dark:text-[#ECEEF2]"
                              >
                                {comm.name}
                              </span>
                            ))}
                            {extraCount > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#15548A]/10 dark:bg-[#4B5563]/15 text-[11px] font-bold text-[#15548A] dark:text-[#E5E7EB]">
                                {t.warehouses.moreCommodities.replace('{count}', String(extraCount))}
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] italic text-[#64748B] dark:text-[#9CA3AF]">
                            {t.warehouses.noCommoditiesAssigned}
                          </p>
                        )}
                      </div>
                    </Link>

                    <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex flex-wrap items-center justify-between gap-2">
                      <Link
                        to={`/employee/warehouses/${encodeURIComponent(wh.id)}`}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15548A] dark:text-[#E5E7EB] hover:underline"
                      >
                        <span>{portal.viewWarehouseStock}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      <Link
                        to={`/employee/stock-movement?warehouseId=${encodeURIComponent(wh.id)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-xs font-bold text-white transition-colors"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>{portal.manageStock}</span>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      </div>
    </WorkspaceLayout>
  );
};
