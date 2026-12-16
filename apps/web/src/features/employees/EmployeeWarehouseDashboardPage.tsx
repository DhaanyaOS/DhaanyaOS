import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpFromLine,
  Boxes,
  ChevronRight,
  Hash,
  MapPin,
  Package,
  RefreshCw,
  ShieldAlert,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { WarehouseStockDonut } from '../../components/WarehouseStockDonut';
import { EmployeeWarehouseDetailSkeleton } from '../../components/ShimmerSkeletons';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { getStockLevelColors } from '../../lib/colorPalette';
import {
  getWarehouseStockDetail,
  WarehouseStockDetailResponse,
} from '../../lib/api';
import { formatStockTonnes, useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeWarehouseDashboardPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId: string }>();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const { business, isAccessLoading, accessError } = useEmployeeAccess();

  const [detail, setDetail] = useState<WarehouseStockDetailResponse | null>(null);
  const [isLoadingStock, setIsLoadingStock] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWarehouseStock = useCallback(async () => {
    if (!warehouseId) {
      setError(t.employeeWarehouse.accessDeniedDesc);
      return;
    }

    setIsLoadingStock(true);
    setError(null);
    try {
      const data = await getWarehouseStockDetail(warehouseId);
      setDetail(data);
    } catch (err) {
      setDetail(null);
      setError(err instanceof Error ? err.message : t.employeeWarehouse.accessDeniedDesc);
    } finally {
      setIsLoadingStock(false);
    }
  }, [t.employeeWarehouse.accessDeniedDesc, warehouseId]);

  useEffect(() => {
    if (!business) return;
    void loadWarehouseStock();
  }, [business, loadWarehouseStock]);

  const isLoading = isAccessLoading || (!detail && !error && !accessError);
  const combinedError = accessError || error;
  const warehouse = detail?.warehouse;
  const stockedCommodities = (detail?.commodities || [])
    .filter((commodity) => commodity.availableQuantityKg > 0)
    .sort(
      (a, b) =>
        b.availableQuantityKg - a.availableQuantityKg || a.name.localeCompare(b.name)
    );
  const stockedCommoditiesLabel =
    stockedCommodities.length > 0
      ? stockedCommodities.map((commodity) => commodity.name).join(', ')
      : warehouse?.storageFocus || t.warehouses.generalStorage;
  const locationParts = [warehouse?.city, warehouse?.state].filter(Boolean);
  const locationText =
    locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        {/* Constant Header & Breadcrumb */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-2.5">
              <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />
              <span>{warehouse?.name || portal.warehouseStockDetailsTitle}</span>
            </h1>
            <nav
              className="mt-1 flex items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]"
              aria-label="Breadcrumb"
            >
              <Link
                to="/employee/warehouses"
                className="hover:text-[#15548A] dark:hover:text-[#38BDF8] transition-colors"
              >
                {t.employeeWarehouse.breadcrumbMyWarehouses}
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#202B36] dark:text-[#F3F4F6] font-bold truncate max-w-[220px]">
                {warehouse?.name || '...'}
              </span>
            </nav>
          </div>

          <Link
            to="/employee/warehouses"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] hover:border-[#15548A] dark:hover:border-[#38BDF8] text-xs font-semibold text-[#202B36] dark:text-[#F3F4F6] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t.employeeWarehouse.backToMyWarehouses}</span>
          </Link>
        </div>

        {isLoading ? (
          <EmployeeWarehouseDetailSkeleton />
        ) : combinedError || !detail || !warehouse ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h1 className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.employeeWarehouse.accessDeniedTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                {combinedError || t.employeeWarehouse.accessDeniedDesc}
              </p>
            </div>
            <Link
              to="/employee/warehouses"
              className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.employeeWarehouse.backToMyWarehouses}</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Warehouse Header Card with Manage Stock Action */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-xs font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                      <Hash className="w-3.5 h-3.5" />
                      <span>{warehouse.warehouseCode}</span>
                    </span>

                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>{t.warehouses.statusActive}</span>
                    </span>

                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 font-medium">
                      <Package className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />
                      <span className="break-words">{stockedCommoditiesLabel}</span>
                    </span>
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-3">
                    <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                    <span className="truncate">{warehouse.name}</span>
                  </h1>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#202B36] dark:text-[#F3F4F6]">
                      <MapPin className="w-4 h-4 text-[#258DB1]" />
                      <span>{locationText}</span>
                    </span>
                    {warehouse.address && <span>• {warehouse.address}</span>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void loadWarehouseStock()}
                    disabled={isLoadingStock}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-[#F7F8F7] dark:bg-[#182334] text-xs font-semibold text-[#202B36] dark:text-[#F3F4F6] hover:border-[#15548A] dark:hover:border-[#38BDF8] transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStock ? 'animate-spin' : ''}`} />
                    <span>{t.employeeHome.retryButton}</span>
                  </button>

                  <Link
                    to={`/employee/stock-movement?warehouseId=${encodeURIComponent(warehouse.id)}`}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>{portal.manageStock}</span>
                  </Link>
                </div>
              </div>
            </section>

            {/* Stock Metrics */}
            {(() => {
              const hasCapacity =
                warehouse.totalCapacityKg !== null && warehouse.totalCapacityKg > 0;
              const capacityColors = hasCapacity
                ? getStockLevelColors(
                    (detail.totals.totalStockKg / (warehouse.totalCapacityKg as number)) * 100,
                    isDark
                  )
                : null;
              return (
                <section className={`grid grid-cols-1 sm:grid-cols-2 ${detail.totals.emptyCapacityKg !== null ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
                  <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                    <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                      {t.employeeWarehouse.metricTotalStock}
                    </span>
                    <p
                      className={`text-2xl font-extrabold tabular-nums ${
                        capacityColors ? '' : 'text-[#15548A] dark:text-[#38BDF8]'
                      }`}
                      style={capacityColors ? { color: capacityColors.accent } : undefined}
                    >
                      {formatStockTonnes(detail.totals.totalStockKg)}
                    </p>
                  </div>

              {detail.totals.emptyCapacityKg !== null && (
                <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                  <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                    {portal.emptyCapacityLabel}
                  </span>
                  <p className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B]">
                    {formatStockTonnes(detail.totals.emptyCapacityKg)}
                  </p>
                </div>
              )}

              <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employeeWarehouse.assignedCommoditiesTitle}
                </span>
                <p className="text-2xl font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                  {detail.totals.commodityCount}
                </p>
              </div>

              <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                  <ArrowDownToLine className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{portal.postedInwardTotal}</span>
                </span>
                <p className="text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatStockTonnes(detail.totals.inwardTotalKg)}
                </p>
              </div>

              <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-1.5">
                <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                  <ArrowUpFromLine className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>{portal.postedOutwardTotal}</span>
                </span>
                <p className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                  {formatStockTonnes(detail.totals.outwardTotalKg)}
                </p>
              </div>
                </section>
              );
            })()}

            {warehouse.totalCapacityKg !== null && warehouse.totalCapacityKg > 0 && (
              <WarehouseStockDonut
                storedKg={detail.totals.totalStockKg}
                totalCapacityKg={warehouse.totalCapacityKg}
                size="md"
              />
            )}

            {/* Commodity-wise Stock Table */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                    <Boxes className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {portal.liveBalancesTitle}
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                      {portal.warehouseStockDetailsSubtitle}
                    </p>
                  </div>
                </div>

                <Link
                  to={`/employee/stock-movement?warehouseId=${encodeURIComponent(warehouse.id)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-xs font-bold text-[#15548A] dark:text-[#38BDF8] transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{portal.manageStock}</span>
                </Link>
              </div>

              {detail.commodities.length === 0 ? (
                <p className="text-sm italic text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employeeWarehouse.noCommoditiesAssigned}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-[#E5E9EF] dark:border-[#374151] text-[11px] uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2]">
                      <tr>
                        <th className="py-2.5 pr-4">{portal.commodityNameLabel}</th>
                        <th className="py-2.5 pr-4 text-right">{portal.availableStockLabel}</th>
                        <th className="py-2.5 text-right">{portal.lastUpdatedLabel}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
                      {detail.commodities.map((comm) => (
                        <tr key={comm.commodityId}>
                          <td className="py-3 pr-4">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                                {comm.name}
                              </span>
                              {!comm.isActive && (
                                <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                                  {portal.inactiveCommodityLabel}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 pr-4 text-right font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                            {formatStockTonnes(comm.availableQuantityKg)}
                          </td>
                          <td className="py-3 text-right text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            {comm.updatedAt
                              ? new Date(comm.updatedAt).toLocaleDateString()
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Recent Posted Stock Movements */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                  <Package className="w-5 h-5" />
                </div>
                <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {portal.recentMovementsTitle}
                </h2>
              </div>

              {detail.recentTransactions.length === 0 ? (
                <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {portal.recentMovementsEmpty}
                </p>
              ) : (
                <div className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
                  {detail.recentTransactions.map((tx) => (
                    <article key={tx.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] font-mono text-[11px] font-bold text-[#15548A] dark:text-[#38BDF8]">
                            {tx.documentNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              tx.transactionType === 'OUTWARD'
                                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800'
                                : tx.transactionType === 'REVERSAL'
                                  ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {tx.transactionType}
                          </span>
                          {tx.status === 'REVERSED' && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800">
                              REVERSED
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                          {tx.transactionDate}
                        </span>
                      </div>

                      {tx.referenceNumber && (
                        <p className="text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                          {t.stockApprovals.referenceNumber}: {tx.referenceNumber}
                        </p>
                      )}
                      {tx.vehicleNumber && (
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          {t.stockApprovals.vehicleNumber}: {tx.vehicleNumber}
                        </p>
                      )}
                      {tx.transactionType === 'INWARD' && tx.senderName && (
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          {t.stockApprovals.supplierName}: {tx.senderName}{tx.senderCity ? `, ${tx.senderCity}` : ''}
                        </p>
                      )}
                      {tx.transactionType === 'OUTWARD' && tx.receiverName && (
                        <p className="text-xs text-[#475569] dark:text-[#CBD5E1]">
                          {t.stockApprovals.customerName}: {tx.receiverName}{tx.receiverCity ? `, ${tx.receiverCity}` : ''}
                        </p>
                      )}
                      {tx.notes && <p className="whitespace-pre-wrap text-xs text-[#64748B] dark:text-[#AAB5C2]">{tx.notes}</p>}

                      {tx.entries.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {tx.entries.map((entry) => (
                            <span
                              key={entry.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-xs"
                            >
                              <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                                {entry.commodityName}:
                              </span>
                              <span className="tabular-nums text-[#64748B] dark:text-[#AAB5C2]">
                                {entry.enteredQuantity} {entry.enteredUnit}
                                {entry.enteredUnit === 'BAG' && entry.bagWeightKg
                                  ? ` (${entry.bagWeightKg} kg)`
                                  : ''}
                              </span>
                              <span className="font-bold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                                ({entry.signedQuantityKg >= 0 ? '+' : ''}
                                {formatStockTonnes(entry.signedQuantityKg)})
                              </span>
                              {entry.pricePerUnit !== null && entry.priceUnit && (
                                <span className="font-semibold tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                                  ₹{entry.pricePerUnit.toFixed(4)} / {entry.priceUnit}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </WorkspaceLayout>
  );
};
