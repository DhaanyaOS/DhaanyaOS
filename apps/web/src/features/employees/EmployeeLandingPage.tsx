import React, { useCallback, useEffect, useState } from 'react';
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
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  User,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { WarehouseStockDonut } from '../../components/WarehouseStockDonut';
import { useTranslation } from '../../i18n/LanguageContext';
import { getStockOverview, StockOverviewResponse } from '../../lib/api';
import { formatStockKg, useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeLandingPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const { user, business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const [overview, setOverview] = useState<StockOverviewResponse | null>(null);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoadingStock(true);
    setStockError(null);
    try {
      const data = await getStockOverview();
      setOverview(data);
    } catch (err) {
      setStockError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsLoadingStock(false);
    }
  }, [t.auth.genericError]);

  useEffect(() => {
    if (!business) return;
    void loadOverview();
  }, [business, loadOverview]);

  const fullName = user?.user_metadata?.full_name || user?.email || '';
  const isLoading = isAccessLoading || (!overview && !stockError && !accessError);
  const combinedError = accessError || stockError;

  const totals = overview?.totals;
  const totalStockKg = totals?.totalStockKg || 0;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        {/* Constant Page Header (visible while data loads) */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-2.5">
              <LayoutDashboard className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />
              <span>{portal.dashboardTitle}</span>
            </h1>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#AAB5C2]">
              {portal.dashboardSubtitle}
            </p>
          </div>

          {!isLoading && !combinedError && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void loadOverview()}
                disabled={isLoadingStock}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] text-xs font-semibold text-[#202B36] dark:text-[#F3F4F6] hover:border-[#15548A] dark:hover:border-[#38BDF8] transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStock ? 'animate-spin' : ''}`} />
                <span>{t.employeeHome.retryButton}</span>
              </button>
              {(overview?.warehouseSummary.length || 0) > 0 && (
                <Link
                  to="/employee/stock-movement"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                  <span>{portal.manageStock}</span>
                </Link>
              )}
            </div>
          )}
        </header>

        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.loadingBusiness}
            </p>
          </div>
        ) : combinedError ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 shadow-xs space-y-4">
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
              onClick={() => {
                if (accessError) void retryAccess();
                else void loadOverview();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t.employeeHome.retryButton}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Welcome & Identity Banner */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{t.employeeHome.badge}</span>
                    </span>
                    {business?.employeeCode && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                        <Hash className="w-3.5 h-3.5" />
                        <span>{business.employeeCode}</span>
                      </span>
                    )}
                  </div>

                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">
                    <span>{t.employeeHome.welcomeTitle}</span>
                    {fullName && (
                      <span className="text-[#15548A] dark:text-[#38BDF8] inline-flex items-center gap-1.5">
                        <User className="w-5 h-5 shrink-0" />
                        <span>{fullName}</span>
                      </span>
                    )}
                  </h2>
                </div>
              </div>
            </section>

          {!overview || overview.warehouseSummary.length === 0 ? (
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-[#F4B51B]">
                <Clock className="w-7 h-7" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {t.employeeHome.pendingWarehouseTitle}
                </h2>
                <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                  {t.employeeHome.pendingWarehouseDesc}
                </p>
              </div>
            </section>
          ) : (
            <>
              {/* Overall Stock Overview KPIs */}
              <section className="space-y-3" aria-label={portal.stockOverviewSection}>
                <div className="flex items-center gap-2">
                  <Boxes className="w-5 h-5 text-[#15548A] dark:text-[#38BDF8]" />
                  <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    {portal.stockOverviewSection}
                  </h2>
                </div>

                <div className={`grid grid-cols-1 sm:grid-cols-2 ${totals?.totalEmptyCapacityKg !== null && totals?.totalEmptyCapacityKg !== undefined ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
                  <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                      {portal.totalStockAcrossWarehouses}
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                      {formatStockKg(totalStockKg)}
                    </p>
                  </div>

                  {totals?.totalEmptyCapacityKg !== null && totals?.totalEmptyCapacityKg !== undefined && (
                    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                        {portal.emptyCapacityLabel}
                      </span>
                      <p className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B]">
                        {formatStockKg(totals.totalEmptyCapacityKg)}
                      </p>
                      {totals.totalCapacityKg !== null && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
                          {portal.totalCapacityLabel}: {formatStockKg(totals.totalCapacityKg)}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                      <WarehouseIcon className="w-3.5 h-3.5 text-[#258DB1]" />
                      <span>{portal.assignedWarehousesCount}</span>
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                      {totals?.warehouseCount ?? 0}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-[#F4B51B]" />
                      <span>{portal.trackedCommoditiesCount}</span>
                    </span>
                    <p className="text-2xl font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                      {totals?.commodityCount ?? 0}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                        <span>{portal.postedInwardTotal}</span>
                      </span>
                      <span className="font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                        {formatStockKg(totals?.totalInwardKg ?? 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-[#E5E9EF] dark:border-[#374151]">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                        <ArrowUpFromLine className="w-3.5 h-3.5" />
                        <span>{portal.postedOutwardTotal}</span>
                      </span>
                      <span className="font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                        {formatStockKg(totals?.totalOutwardKg ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Commodity-wise Stock Representation */}
              <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-7 shadow-xs space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                    <h2 className="text-lg sm:text-xl font-bold text-[#202B36] dark:text-[#F3F4F6] flex items-center gap-2">
                      <Package className="w-5 h-5 text-[#15548A] dark:text-[#38BDF8]" />
                      <span>{portal.commodityWiseTitle}</span>
                    </h2>
                    <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                      {portal.commodityWiseSubtitle}
                    </p>
                  </div>
                </div>

                {overview.commoditySummary.length === 0 ? (
                  <p className="text-sm italic text-[#64748B] dark:text-[#AAB5C2]">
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
                          className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm sm:text-base font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                                {commodity.name}
                              </span>
                              {!commodity.isActive && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                                  {portal.inactiveCommodityLabel}
                                </span>
                              )}
                              <span className="text-[11px] font-medium text-[#64748B] dark:text-[#AAB5C2]">
                                • {commodity.warehouseCount} {portal.warehousesCountLabel}
                              </span>
                            </div>

                            <div className="text-right">
                              <span className="text-sm sm:text-base font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                                {formatStockKg(commodity.totalQuantityKg)}
                              </span>
                              {totalStockKg > 0 && (
                                <span className="ml-2 text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                                  ({sharePct}% {portal.shareOfTotalLabel})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-[#E5E9EF] dark:bg-[#374151] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#15548A] dark:bg-[#38BDF8] transition-all duration-300"
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {commodity.warehouses.map((whEntry) => (
                              <Link
                                key={`${commodity.commodityId}-${whEntry.warehouseId}`}
                                to={`/employee/warehouses/${encodeURIComponent(whEntry.warehouseId)}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] hover:border-[#15548A] dark:hover:border-[#38BDF8] text-xs transition-colors"
                              >
                                <span className="font-mono font-bold text-[11px] text-[#15548A] dark:text-[#38BDF8]">
                                  {whEntry.warehouseCode}
                                </span>
                                <span className="text-[#64748B] dark:text-[#AAB5C2]">
                                  {whEntry.warehouseName}:
                                </span>
                                <span className="font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                                  {formatStockKg(whEntry.availableQuantityKg)}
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
                  <h2 className="text-lg sm:text-xl font-bold text-[#202B36] dark:text-[#F3F4F6] flex items-center gap-2">
                    <WarehouseIcon className="w-5 h-5 text-[#15548A] dark:text-[#38BDF8]" />
                    <span>{portal.warehouseWiseTitle}</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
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
                        className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                                  <Hash className="w-3 h-3" />
                                  <span>{wh.warehouseCode}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                                  <MapPin className="w-3.5 h-3.5 text-[#258DB1]" />
                                  <span className="truncate">{locationText}</span>
                                </span>
                              </div>
                              <h3 className="text-base sm:text-lg font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                                {wh.name}
                              </h3>
                            </div>

                            <div className="text-right shrink-0">
                              <span className="text-base sm:text-lg font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8] block">
                                {formatStockKg(wh.totalStockKg)}
                              </span>
                              {totalStockKg > 0 && (
                                <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                                  {whSharePct}%
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="h-2 w-full rounded-full bg-[#E5E9EF] dark:bg-[#374151] overflow-hidden">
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
                            <p className="text-xs italic text-[#64748B] dark:text-[#AAB5C2]">
                              {t.warehouses.noCommoditiesAssigned}
                            </p>
                          ) : (
                            <div className="divide-y divide-[#E5E9EF] dark:divide-[#374151] border border-[#E5E9EF] dark:border-[#374151] rounded-xl overflow-hidden">
                              {wh.commodities.map((c) => (
                                <div
                                  key={c.commodityId}
                                  className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F7F8F7]/60 dark:bg-[#182334]/60 text-xs"
                                >
                                  <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6] truncate">
                                    {c.name}
                                  </span>
                                  <span className="font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6] shrink-0">
                                    {formatStockKg(c.availableQuantityKg)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#374151] flex flex-wrap items-center justify-between gap-2">
                          <Link
                            to={`/employee/warehouses/${encodeURIComponent(wh.id)}`}
                            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15548A] dark:text-[#38BDF8] hover:underline"
                          >
                            <span>{portal.viewWarehouseStock}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                          <Link
                            to={`/employee/stock-movement?warehouseId=${encodeURIComponent(wh.id)}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-xs font-bold text-[#15548A] dark:text-[#38BDF8] transition-colors"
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
