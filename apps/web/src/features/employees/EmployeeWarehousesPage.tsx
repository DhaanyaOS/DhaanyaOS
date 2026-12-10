import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Clock,
  Hash,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { WarehouseStockDonut } from '../../components/WarehouseStockDonut';
import { useTranslation } from '../../i18n/LanguageContext';
import { getStockOverview, WarehouseStockSummary } from '../../lib/api';
import { formatStockKg, useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeWarehousesPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const { business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const [warehouses, setWarehouses] = useState<WarehouseStockSummary[]>([]);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const loadWarehouses = useCallback(async () => {
    setIsLoadingData(true);
    setDataError(null);
    try {
      const overview = await getStockOverview();
      setWarehouses(overview.warehouseSummary || []);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsLoadingData(false);
      setHasLoadedData(true);
    }
  }, [t.auth.genericError]);

  useEffect(() => {
    if (!business) return;
    void loadWarehouses();
  }, [business, loadWarehouses]);

  const isLoading = isAccessLoading || (!hasLoadedData && !dataError && !accessError);
  const combinedError = accessError || dataError;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        {/* Constant Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] flex items-center gap-2.5">
              <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />
              <span>{portal.myWarehousesTitle}</span>
              {!isLoading && !combinedError && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                  {warehouses.length}
                </span>
              )}
            </h1>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#AAB5C2]">
              {portal.myWarehousesSubtitle}
            </p>
          </div>

          {!isLoading && !combinedError && (
            <button
              type="button"
              onClick={() => void loadWarehouses()}
              disabled={isLoadingData}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] text-xs font-semibold text-[#202B36] dark:text-[#F3F4F6] hover:border-[#15548A] dark:hover:border-[#38BDF8] transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
              <span>{t.employeeHome.retryButton}</span>
            </button>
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
                else void loadWarehouses();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t.employeeHome.retryButton}</span>
            </button>
          </div>
        ) : (
          <>

          {warehouses.length === 0 ? (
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                    className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] hover:border-[#15548A] dark:hover:border-[#38BDF8] rounded-2xl p-5 sm:p-6 shadow-xs hover:shadow-md flex flex-col justify-between gap-4 transition-all duration-150"
                  >
                    <Link
                      to={`/employee/warehouses/${encodeURIComponent(wh.id)}`}
                      className="group space-y-3 block focus:outline-hidden"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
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

                      <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6] group-hover:text-[#15548A] dark:group-hover:text-[#38BDF8] transition-colors truncate">
                        {wh.name}
                      </h2>

                      {wh.totalCapacityKg !== null && wh.totalCapacityKg > 0 ? (
                        <WarehouseStockDonut
                          storedKg={wh.totalStockKg}
                          totalCapacityKg={wh.totalCapacityKg}
                          size="sm"
                        />
                      ) : (
                        <div className="p-3 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                            {portal.availableStockLabel}
                          </span>
                          <span className="text-sm font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                            {formatStockKg(wh.totalStockKg)}
                          </span>
                        </div>
                      )}

                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 font-medium">
                        <Package className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />
                        <span className="truncate">
                          {wh.storageFocus || t.warehouses.generalStorage}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                          <span className="font-medium text-[#202B36] dark:text-[#F3F4F6] truncate">
                            {locationText}
                          </span>
                        </div>
                        {wh.address && <p className="pl-5 text-[11px] line-clamp-2">{wh.address}</p>}
                      </div>

                      <div className="pt-2 border-t border-[#E5E9EF]/70 dark:border-[#374151]/70 space-y-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8]" />
                          <span>{t.warehouses.assignedCommoditiesLabel}</span>
                        </span>
                        {wh.commodities.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {visibleCommodities.map((comm) => (
                              <span
                                key={comm.commodityId}
                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-semibold text-[#202B36] dark:text-[#F3F4F6]"
                              >
                                {comm.name}
                              </span>
                            ))}
                            {extraCount > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#15548A]/10 dark:bg-[#38BDF8]/15 text-[11px] font-bold text-[#15548A] dark:text-[#38BDF8]">
                                {t.warehouses.moreCommodities.replace('{count}', String(extraCount))}
                              </span>
                            )}
                          </div>
                        ) : (
                          <p className="text-[11px] italic text-[#64748B] dark:text-[#AAB5C2]">
                            {t.warehouses.noCommoditiesAssigned}
                          </p>
                        )}
                      </div>
                    </Link>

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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-xs font-bold text-white transition-colors"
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
