import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Boxes,
  MapPin,
  Package,
  Pencil,
  ShieldAlert,
  Users,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  resolveEffectiveWarehouseCapacity,
  WarehouseStockDonut,
} from '../../components/WarehouseStockDonut';
import { OwnerWarehouseDetailSkeleton } from '../../components/ShimmerSkeletons';
import { ScopedStockHistorySection } from '../stock/ScopedStockHistorySection';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { getStockLevelColors } from '../../lib/colorPalette';
import { ROUTES } from '../../lib/routes';
import { useSupportView } from '../../lib/supportMode';
import {
  BusinessData,
  Warehouse,
  WarehouseStockDetailResponse,
  WarehouseCommodity,
  getCurrentBusiness,
  getWarehouseById,
  getWarehouseCommodities,
  getWarehouseStockDetail,
  peekCachedCurrentBusiness,
  peekCachedWarehouseById,
  peekCachedWarehouseCommodities,
  peekCachedWarehouseStockDetail,
} from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { EditWarehouseModal } from './EditWarehouseModal';

export const OwnerWarehouseDetailsPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId: string }>();
  const { isSupportView } = useSupportView();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedWh = warehouseId ? peekCachedWarehouseById(warehouseId)?.warehouse || null : null;
  const cachedStock = warehouseId ? peekCachedWarehouseStockDetail(warehouseId) || null : null;
  const cachedWhCommodities = warehouseId
    ? peekCachedWarehouseCommodities(warehouseId)?.commodities || []
    : [];

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(cachedWh);
  const [stockDetail, setStockDetail] = useState<WarehouseStockDetailResponse | null>(cachedStock);
  const [assignedCommodities, setAssignedCommodities] =
    useState<WarehouseCommodity[]>(cachedWhCommodities);
  const [isLoadingDetails, setIsLoadingDetails] = useState(!(cachedBusiness && cachedWh && cachedStock));
  const [pageError, setPageError] = useState<string | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editSuccessMessage, setEditSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!warehouseId) {
      setPageError(t.employeeWarehouse.accessDeniedDesc);
      setIsLoadingDetails(false);
      return () => {
        active = false;
      };
    }

    const loadDetails = async () => {
      if (
        !(
          peekCachedCurrentBusiness()?.business &&
          peekCachedWarehouseById(warehouseId) &&
          peekCachedWarehouseStockDetail(warehouseId)
        )
      ) {
        setIsLoadingDetails(true);
      }
      setPageError(null);
      try {
        const businessResult = await getCurrentBusiness();
        if (!active) return;
        if (!businessResult?.hasBusiness || !businessResult.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }

        const currentBusiness = businessResult.business;
        const role = (currentBusiness.role || '').toUpperCase();
        if (role !== 'OWNER' && role !== 'ADMIN') {
          navigate(ROUTES.OWNER.WAREHOUSES, { replace: true });
          return;
        }
        setBusiness(currentBusiness);

        // Stage 1 (priority above-the-fold): warehouse details, live stock donut, and commodity balances
        const [warehouseResult, stockResult, commodityResult] = await Promise.all([
          getWarehouseById(warehouseId),
          getWarehouseStockDetail(warehouseId),
          getWarehouseCommodities(warehouseId),
        ]);
        if (!active) return;
        setWarehouse(warehouseResult.warehouse);
        setStockDetail(stockResult);
        setAssignedCommodities(commodityResult.commodities);
      } catch (error) {
        if (!active) return;
        setPageError(error instanceof Error ? error.message : t.employeeWarehouse.accessDeniedDesc);
      } finally {
        if (active) setIsLoadingDetails(false);
      }
    };

    void loadDetails();
    return () => {
      active = false;
    };
  }, [navigate, t.employeeWarehouse.accessDeniedDesc, warehouseId]);

  const refreshWarehouseAfterEdit = useCallback(async () => {
    if (!warehouseId) return;
    try {
      const [warehouseResult, stockResult, commodityResult] = await Promise.all([
        getWarehouseById(warehouseId),
        getWarehouseStockDetail(warehouseId),
        getWarehouseCommodities(warehouseId),
      ]);
      setWarehouse(warehouseResult.warehouse);
      setStockDetail(stockResult);
      setAssignedCommodities(commodityResult.commodities);
    } catch {
      // Preserve current view on transient background sync errors.
    }
  }, [warehouseId]);

  useQueryTagSync(
    ['warehouses', 'commodities', 'stock:overview'],
    refreshWarehouseAfterEdit,
    { enabled: Boolean(warehouseId && business), pollIntervalMs: 20_000 }
  );

  const assignedEmployees = warehouse?.assignedEmployees || [];
  const currentStockCommodities = (stockDetail?.commodities || []).filter(
    (commodity) => commodity.availableQuantityKg > 0
  );
  const largestStockQuantityKg = currentStockCommodities[0]?.availableQuantityKg || 0;
  const stockedCommoditiesLabel =
    currentStockCommodities.length > 0
      ? currentStockCommodities.map((commodity) => commodity.name).join(', ')
      : warehouse?.storageFocus || '';
  const locationParts = [warehouse?.city, warehouse?.state].filter(Boolean);
  const locationText =
    locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageHeader
            icon={<WarehouseIcon className="h-6 w-6 text-[#15548A] dark:text-[#E5E7EB]" />}
            title={t.employeePortal.warehouseStockDetailsTitle}
            subtitle={t.employeePortal.warehouseStockDetailsSubtitle}
          />
          <Link
            to={ROUTES.OWNER.WAREHOUSES}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E9EF] bg-white px-3 py-2 text-xs font-semibold text-[#202B36] transition-colors hover:border-[#15548A] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#ECEEF2] dark:hover:border-[#525B6B]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t.warehouses.pageTitle}</span>
          </Link>
        </div>

        {isLoadingDetails ? (
          <OwnerWarehouseDetailSkeleton />
        ) : pageError || !warehouse || !stockDetail ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 p-8 text-center dark:border-red-800 dark:bg-red-950/30"
          >
            <ShieldAlert className="h-8 w-8 text-red-600 dark:text-red-400" />
            <p className="text-sm text-red-800 dark:text-red-200">
              {pageError || t.employeeWarehouse.accessDeniedDesc}
            </p>
            <Link
              to={ROUTES.OWNER.WAREHOUSES}
              className="inline-flex items-center gap-2 rounded-lg bg-[#15548A] px-4 py-2 text-sm font-bold text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              {t.warehouses.pageTitle}
            </Link>
          </div>
        ) : (
          <>
            <SuccessDialog
              isOpen={Boolean(editSuccessMessage)}
              title={warehouse.name}
              message={editSuccessMessage}
              onClose={() => setEditSuccessMessage(null)}
            />

            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h1 className="break-words text-xl font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2] sm:text-2xl">
                        {warehouse.name}
                      </h1>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-1 font-mono text-xs font-bold text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB]">
                          {warehouse.warehouseCode}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${warehouse.status.toUpperCase() === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                        >
                          {warehouse.status.toUpperCase() === 'ACTIVE'
                            ? t.warehouses.statusActive
                            : t.warehouses.statusInactive}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
                          <MapPin className="h-3.5 w-3.5 text-[#258DB1]" />
                          {locationText}
                        </span>
                        {stockedCommoditiesLabel && (
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
                            <Package className="h-3.5 w-3.5 shrink-0 text-[#258DB1]" />
                            <span className="break-words">{stockedCommoditiesLabel}</span>
                          </span>
                        )}
                      </div>
                      {warehouse.address && (
                        <p className="mt-2 max-w-3xl text-sm text-[#64748B] dark:text-[#9CA3AF]">
                          {warehouse.address}
                        </p>
                      )}
                    </div>
                    {!isSupportView && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditSuccessMessage(null);
                          setIsEditModalOpen(true);
                        }}
                        aria-label={`${t.warehouses.editWarehouse} ${warehouse.name}`}
                        title={t.warehouses.editWarehouse}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E9EF] bg-white text-[#202B36] transition-colors hover:border-[#15548A] hover:text-[#15548A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:hover:border-[#525B6B] dark:hover:text-white"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-4 dark:border-[#2A2F38] sm:grid-cols-2">
                    <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                          <Users className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#E5E7EB]" />
                          <span>{t.warehouses.assignedEmployeesLabel}</span>
                        </span>
                        <span className="shrink-0 text-lg font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                          {warehouse.assignedEmployeeCount ?? assignedEmployees.length}
                        </span>
                      </div>
                      {assignedEmployees.length === 0 ? (
                        <p className="mt-2 border-t border-[#E5E9EF] pt-2 text-xs text-[#64748B] dark:border-[#2A2F38] dark:text-[#9CA3AF]">
                          {t.warehouses.noEmployeesAssigned}
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 border-t border-[#E5E9EF] pt-2 dark:border-[#2A2F38]">
                          {assignedEmployees.map((employee) => (
                            <li
                              key={employee.userId}
                              className="flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="min-w-0 break-words font-medium text-[#202B36] dark:text-[#ECEEF2]">
                                {employee.fullName}
                              </span>
                              {employee.employeeCode && (
                                <span className="shrink-0 font-mono text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                  {employee.employeeCode}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                          <Package className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#E5E7EB]" />
                          <span>{t.warehouses.assignedCommoditiesLabel}</span>
                        </span>
                        <span className="shrink-0 text-lg font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                          {assignedCommodities.length}
                        </span>
                      </div>
                      {assignedCommodities.length === 0 ? (
                        <p className="mt-2 border-t border-[#E5E9EF] pt-2 text-xs text-[#64748B] dark:border-[#2A2F38] dark:text-[#9CA3AF]">
                          {t.warehouses.noCommoditiesAssigned}
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 border-t border-[#E5E9EF] pt-2 dark:border-[#2A2F38]">
                          {assignedCommodities.map((commodity) => (
                            <li
                              key={commodity.commodityId}
                              className="flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="min-w-0 break-words font-medium text-[#202B36] dark:text-[#ECEEF2]">
                                {commodity.name}
                              </span>
                              {!commodity.isActive && (
                                <span className="shrink-0 rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                  {t.warehouses.inactiveCommodityTag}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>

                <div className="border-t border-[#E5E9EF] pt-5 dark:border-[#2A2F38] lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <h2 className="mb-4 text-base font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {t.warehouses.capacityTitle}
                  </h2>
                  {(() => {
                    const effectiveCapacity = resolveEffectiveWarehouseCapacity(
                      stockDetail.totals.totalStockKg,
                      stockDetail.totals.totalCapacityKg
                    );
                    const capacityColors = getStockLevelColors(
                      effectiveCapacity.occupiedPercentage,
                      isDark
                    );

                    return (
                      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4">
                        <div className="flex flex-col items-center gap-3">
                          <WarehouseStockDonut
                            storedKg={stockDetail.totals.totalStockKg}
                            totalCapacityKg={stockDetail.totals.totalCapacityKg}
                            showStatistics={false}
                            size="lg"
                          />
                          <div className="flex flex-col gap-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: capacityColors.solid }}
                              />
                              {t.warehouses.storedLabel}
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="h-2.5 w-2.5 rounded-full bg-[#F4B51B]" />
                              {t.warehouses.emptyLabel}
                            </span>
                          </div>
                        </div>
                        <div className="min-w-0 w-full max-w-[15rem] justify-self-end space-y-2">
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                              {t.employeeWarehouse.metricTotalStock}
                            </p>
                            <p
                              className="mt-0.5 text-base font-extrabold tabular-nums"
                              style={{ color: capacityColors.accent }}
                            >
                              {formatStockTonnes(effectiveCapacity.storedKg)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                              {t.employeePortal.totalCapacityLabel}
                            </p>
                            <p className="mt-0.5 text-base font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                              {formatStockTonnes(effectiveCapacity.totalCapacityKg)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                              {t.employeePortal.emptyCapacityLabel}
                            </p>
                            <p className="mt-0.5 text-base font-extrabold tabular-nums text-amber-700 dark:text-[#D4A039]">
                              {formatStockTonnes(effectiveCapacity.emptyCapacityKg)}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6">
              <header className="mb-4 flex items-center gap-2.5">
                <Boxes className="h-5 w-5 text-[#15548A] dark:text-[#E5E7EB]" />
                <h2 className="text-base font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {t.warehouses.stockDistributionLabel}
                </h2>
              </header>
              {currentStockCommodities.length === 0 ? (
                <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {t.warehouses.noCurrentStock}
                </p>
              ) : (
                <div className="space-y-4">
                  {currentStockCommodities.map((commodity) => {
                    const barWidth =
                      largestStockQuantityKg > 0
                        ? (commodity.availableQuantityKg / largestStockQuantityKg) * 100
                        : 0;
                    const levelColors = getStockLevelColors(barWidth, isDark);
                    return (
                      <div key={commodity.commodityId} className="min-w-0">
                        <div className="mb-1.5 flex min-w-0 items-baseline justify-between gap-3 text-sm">
                          <span className="flex min-w-0 items-center gap-2 font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: levelColors.solid }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 break-words">{commodity.name}</span>
                          </span>
                          <span
                            className="shrink-0 font-bold tabular-nums"
                            style={{ color: levelColors.accent }}
                          >
                            {formatStockTonnes(commodity.availableQuantityKg)}
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#2A2F38]">
                          <div
                            className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
                            style={{
                              width: `${Math.max(1, barWidth)}%`,
                              backgroundColor: levelColors.solid,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <ScopedStockHistorySection
              lockedWarehouseId={warehouseId}
              commodities={assignedCommodities.map((c) => ({
                id: c.commodityId,
                name: c.name,
              }))}
              exportFilenamePrefix={
                `${warehouse.name}-${warehouse.warehouseCode}`
                  .trim()
                  .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '-')
                  .replace(/\s+/g, '-')
                  .replace(/^-+|-+$/g, '')
                  .slice(0, 60) || 'warehouse'
              }
              title={t.warehouseHistory.title}
              description={t.warehouseHistory.description}
            />
          </>
        )}
      </div>

      <EditWarehouseModal
        warehouse={warehouse}
        isOpen={isEditModalOpen && !isSupportView}
        onClose={() => setIsEditModalOpen(false)}
        onPartialUpdate={refreshWarehouseAfterEdit}
        onSaved={async (message) => {
          setIsEditModalOpen(false);
          setEditSuccessMessage(message);
          await refreshWarehouseAfterEdit();
        }}
      />
    </WorkspaceLayout>
  );
};
