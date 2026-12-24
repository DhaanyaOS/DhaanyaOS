import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpFromLine,
  BadgeCheck,
  Boxes,
  Clock,
  Hash,
  LayoutDashboard,
  MapPin,
  Package,
  RefreshCw,
  User,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import {
  resolveAggregateWarehouseCapacity,
  WarehouseStockDonut,
} from '../../components/WarehouseStockDonut';
import { EmployeeDashboardSkeleton } from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { getStockOverview, peekCachedStockOverview, StockOverviewResponse } from '../../lib/api';
import { formatStockTonnes, useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeLandingPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const { user, business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const cachedOverview = peekCachedStockOverview() || null;
  const [overview, setOverview] = useState<StockOverviewResponse | null>(cachedOverview);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (!silent && (forceRefresh || !peekCachedStockOverview())) {
        setIsLoadingStock(true);
      }
      if (!silent) {
        setStockError(null);
      }
      try {
        const data = await getStockOverview({ forceRefresh });
        setOverview(data);
        setStockError(null);
      } catch (err) {
        if (!silent) {
          setStockError(err instanceof Error ? err.message : t.auth.genericError);
        }
      } finally {
        if (!silent) {
          setIsLoadingStock(false);
        }
      }
    },
    [t.auth.genericError]
  );

  useEffect(() => {
    if (!business) return;
    void loadOverview(false);
  }, [business, loadOverview]);

  useQueryTagSync(
    ['stock:overview'],
    () => loadOverview(false, true),
    { enabled: Boolean(business), pollIntervalMs: 20_000 }
  );

  const fullName = user?.user_metadata?.full_name || user?.email || '';
  const isLoading = isAccessLoading || (!overview && !stockError && !accessError);
  const combinedError = accessError || stockError;

  const totals = overview?.totals;
  const totalStockKg = totals?.totalStockKg || 0;
  const capacityTotals = useMemo(
    () =>
      resolveAggregateWarehouseCapacity(overview?.warehouseSummary || [], {
        totalCapacityKg: totals?.totalCapacityKg,
        totalEmptyCapacityKg: totals?.totalEmptyCapacityKg,
      }),
    [overview?.warehouseSummary, totals?.totalCapacityKg, totals?.totalEmptyCapacityKg]
  );

  const headerIcon = useMemo(
    () => <LayoutDashboard className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadOverview(true);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadOverview]);

  const handleRetry = useCallback(async () => {
    setIsRetrying(true);
    try {
      if (accessError) await retryAccess();
      else await loadOverview(true);
    } finally {
      setIsRetrying(false);
    }
  }, [accessError, loadOverview, retryAccess]);

  const headerActions = useMemo(
    () =>
      !combinedError ? (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing || isLoadingStock || isAccessLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2] hover:border-[#15548A] dark:hover:border-[#525B6B] transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing || isLoadingStock || isAccessLoading ? 'animate-spin' : ''}`}
            />
            <span>
              {isRefreshing ? t.workspace.refreshingButton : t.workspace.refreshButton}
            </span>
          </button>
          {(overview === null || overview.warehouseSummary.length > 0) && (
            <Link
              to="/employee/stock-movement"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>{portal.manageStock}</span>
            </Link>
          )}
        </div>
      ) : null,
    [
      combinedError,
      handleRefresh,
      isAccessLoading,
      isLoadingStock,
      isRefreshing,
      overview,
      portal.manageStock,
      t.workspace.refreshButton,
      t.workspace.refreshingButton,
    ]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={portal.dashboardTitle}
          subtitle={portal.dashboardSubtitle}
          actions={headerActions}
        />

        {isLoading ? (
          <EmployeeDashboardSkeleton />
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
          <div className="space-y-6">
            {/* Welcome & Identity Banner */}
            <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{t.employeeHome.badge}</span>
                    </span>
                    {business?.employeeCode && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
                        <Hash className="w-3.5 h-3.5" />
                        <span>{business.employeeCode}</span>
                      </span>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">
                    <span>{t.employeeHome.welcomeTitle}</span>
                    {fullName && (
                      <span className="text-[#15548A] dark:text-[#E5E7EB] inline-flex items-center gap-1.5">
                        <User className="w-5 h-5 shrink-0" />
                        <span>{fullName}</span>
                      </span>
                    )}
                  </h2>
                </div>
              </div>
            </section>

          {!overview || overview.warehouseSummary.length === 0 ? (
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
            <>
              {/* Overall Stock Overview KPIs */}
              <section className="space-y-3" aria-label={portal.stockOverviewSection}>
                <div className="flex items-center gap-2">
                  <Boxes className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />
                  <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {portal.stockOverviewSection}
                  </h2>
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-2 ${capacityTotals.totalEmptyCapacityKg !== null ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
                  <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                      {portal.totalStockAcrossWarehouses}
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                      {formatStockTonnes(totalStockKg)}
                    </p>
                  </div>

                  {capacityTotals.totalEmptyCapacityKg !== null && (
                    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-1.5">
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                        {portal.emptyCapacityLabel}
                      </span>
                      <p className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-[#D4A039]">
                        {formatStockTonnes(capacityTotals.totalEmptyCapacityKg)}
                      </p>
                      {capacityTotals.totalCapacityKg !== null && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                          {portal.totalCapacityLabel}: {formatStockTonnes(capacityTotals.totalCapacityKg)}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                      <WarehouseIcon className="w-3.5 h-3.5 text-[#258DB1]" />
                      <span>{portal.assignedWarehousesCount}</span>
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                      {totals?.warehouseCount ?? 0}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-[#F4B51B]" />
                      <span>{portal.trackedCommoditiesCount}</span>
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                      {totals?.commodityCount ?? 0}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        <span>{portal.postedInwardTotal}</span>
                      </span>
                      <span className="font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                        {formatStockTonnes(totals?.totalInwardKg ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                        <ArrowUpFromLine className="w-3.5 h-3.5" />
                        <span>{portal.postedOutwardTotal}</span>
                      </span>
                      <span className="font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                        {formatStockTonnes(totals?.totalOutwardKg ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Commodity-wise Stock Representation */}
              <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-7 shadow-xs space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                    <h2 className="text-lg sm:text-xl font-bold text-[#202B36] dark:text-[#ECEEF2] flex items-center gap-2">
                      <Package className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />
                      <span>{portal.commodityWiseTitle}</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                      {portal.commodityWiseSubtitle}
                    </p>
                  </div>
                </div>

                {overview.commoditySummary.length === 0 ? (
                  <p className="text-sm italic text-[#64748B] dark:text-[#9CA3AF]">
                    {portal.noCommoditiesInStock}
                  </p>
                ) : (
                  <div className="space-y-4">
                    {overview.commoditySummary.map((commodity) => {
                      const sharePct =
                        totalStockKg > 0
                          ? Math.min(100, Math.round((commodity.totalQuantityKg / totalStockKg) * 100))
                          : 0;

                      return (
                        <div
                          key={commodity.commodityId}
                          className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm sm:text-base font-bold text-[#202B36] dark:text-[#ECEEF2] truncate">
                                {commodity.name}
                              </span>
                              {!commodity.isActive && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                                  {portal.inactiveCommodityLabel}
                                </span>
                              )}
                              <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF]">
                                • {commodity.warehouseCount} {portal.warehousesCountLabel}
                              </span>
                            </div>

                            <div className="text-right">
                              <span className="text-sm sm:text-base font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                                {formatStockTonnes(commodity.totalQuantityKg)}
                              </span>
                              {totalStockKg > 0 && (
                                <span className="ml-2 text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                  ({sharePct}% {portal.shareOfTotalLabel})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-[#E5E9EF] dark:bg-[#2A2F38] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#15548A] dark:bg-[#4B5563] transition-all duration-300"
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {commodity.warehouses.map((whEntry) => (
                              <Link
                                key={`${commodity.commodityId}-${whEntry.warehouseId}`}
                                to={`/employee/warehouses/${encodeURIComponent(whEntry.warehouseId)}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] hover:border-[#15548A] dark:hover:border-[#525B6B] text-xs transition-colors"
                              >
                                <span className="font-mono font-bold text-[11px] text-[#15548A] dark:text-[#E5E7EB]">
                                  {whEntry.warehouseCode}
                                </span>
                                <span className="text-[#64748B] dark:text-[#9CA3AF]">
                                  {whEntry.warehouseName}:
                                </span>
                                <span className="font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                                  {formatStockTonnes(whEntry.availableQuantityKg)}
                                </span>
                              </Link>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Warehouse-wise Stock Representation */}
              <section className="space-y-4">
                <div>
                  <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                  <h2 className="text-lg sm:text-xl font-bold text-[#202B36] dark:text-[#ECEEF2] flex items-center gap-2">
                    <WarehouseIcon className="w-5 h-5 text-[#15548A] dark:text-[#E5E7EB]" />
                    <span>{portal.warehouseWiseTitle}</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                    {portal.warehouseWiseSubtitle}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {overview.warehouseSummary.map((wh) => {
                    const whSharePct =
                      totalStockKg > 0
                        ? Math.min(100, Math.round((wh.totalStockKg / totalStockKg) * 100))
                        : 0;
                    const locationParts = [wh.city, wh.state].filter(Boolean);
                    const locationText =
                      locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;

                    return (
                      <div
                        key={wh.id}
                        className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#E5E7EB]">
                                  <Hash className="w-3 h-3" />
                                  <span>{wh.warehouseCode}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                                  <MapPin className="w-3.5 h-3.5 text-[#258DB1]" />
                                  <span className="truncate">{locationText}</span>
                                </span>
                              </div>
                              <h3 className="text-base sm:text-lg font-bold text-[#202B36] dark:text-[#ECEEF2] truncate">
                                {wh.name}
                              </h3>
                            </div>

                            <div className="text-right shrink-0">
                              <span className="text-base sm:text-lg font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB] block">
                                {formatStockTonnes(wh.totalStockKg)}
                              </span>
                              {totalStockKg > 0 && (
                                <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                  {whSharePct}%
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-[#E5E9EF] dark:bg-[#2A2F38] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-300"
                              style={{ width: `${whSharePct}%` }}
                            />
                          </div>

                          <WarehouseStockDonut
                            storedKg={wh.totalStockKg}
                            totalCapacityKg={wh.totalCapacityKg}
                            size="sm"
                          />

                          {wh.commodities.length === 0 ? (
                            <p className="text-xs italic text-[#64748B] dark:text-[#9CA3AF]">
                              {t.warehouses.noCommoditiesAssigned}
                            </p>
                          ) : (
                            <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-xl overflow-hidden">
                              {wh.commodities.map((c) => (
                                <div
                                  key={c.commodityId}
                                  className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F7F8F7]/60 dark:bg-[#13161B]/60 text-xs"
                                >
                                  <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2] truncate">
                                    {c.name}
                                  </span>
                                  <span className="font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2] shrink-0">
                                    {formatStockTonnes(c.availableQuantityKg)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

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
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#2A2F38] dark:hover:bg-[#343A46] text-xs font-bold text-[#15548A] dark:text-[#E5E7EB] transition-colors"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>{portal.manageStock}</span>
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      )}
      </div>
    </WorkspaceLayout>
  );
};
