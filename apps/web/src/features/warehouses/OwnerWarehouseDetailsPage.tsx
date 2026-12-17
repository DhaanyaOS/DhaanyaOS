import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  MapPin,
  Package,
  Pencil,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingCombobox } from '../../components/FloatingCombobox';
import { FloatingDatePicker } from '../../components/FloatingDatePicker';
import {
  resolveEffectiveWarehouseCapacity,
  WarehouseStockDonut,
} from '../../components/WarehouseStockDonut';
import {
  OwnerWarehouseDetailSkeleton,
  WarehouseTransactionHistorySkeleton,
} from '../../components/ShimmerSkeletons';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { getStockLevelColors } from '../../lib/colorPalette';
import { ROUTES } from '../../lib/routes';
import {
  BusinessData,
  Warehouse,
  WarehouseHistoryActor,
  WarehouseHistoryFilters,
  WarehouseHistoryPage,
  WarehouseStockDetailResponse,
  WarehouseCommodity,
  exportWarehouseStockHistory,
  getCurrentBusiness,
  getWarehouseById,
  getWarehouseCommodities,
  getWarehouseHistoryActors,
  getWarehouseStockDetail,
  getWarehouseStockHistory,
} from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { EditWarehouseModal } from './EditWarehouseModal';

const EMPTY_FILTERS: WarehouseHistoryFilters = {};

function replaceTokens(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.replace(`{${key}}`, value),
    template
  );
}

function transactionLabel(
  transactionType: string,
  status: string,
  reversalOfDocumentNumber: string | null,
  labels: {
    opening: string;
    reversal: string;
    reversedOriginal: string;
    inward: string;
    outward: string;
  }
): string {
  if (transactionType === 'OPENING') return labels.opening;
  if (transactionType === 'REVERSAL') {
    return reversalOfDocumentNumber
      ? `${labels.reversal} · ${reversalOfDocumentNumber}`
      : labels.reversal;
  }
  const direction = transactionType === 'INWARD' ? labels.inward : labels.outward;
  return status === 'REVERSED' ? `${direction} · ${labels.reversedOriginal}` : direction;
}

export const OwnerWarehouseDetailsPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId: string }>();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [stockDetail, setStockDetail] = useState<WarehouseStockDetailResponse | null>(null);
  const [assignedCommodities, setAssignedCommodities] = useState<WarehouseCommodity[]>([]);
  const [actors, setActors] = useState<WarehouseHistoryActor[]>([]);
  const [history, setHistory] = useState<WarehouseHistoryPage | null>(null);
  const [filters, setFilters] = useState<WarehouseHistoryFilters>(EMPTY_FILTERS);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<WarehouseHistoryFilters>(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [isLoadingDetails, setIsLoadingDetails] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [isExporting, setIsExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [detailsReady, setDetailsReady] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editSuccessMessage, setEditSuccessMessage] = useState<string | null>(null);
  const historyRequestIdRef = useRef(0);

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
      setIsLoadingDetails(true);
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
        setDetailsReady(true);

        // Stage 2 (progressive, non-blocking): fetch transaction history filter actors
        void getWarehouseHistoryActors(warehouseId)
          .then((actorResult) => {
            if (active) setActors(actorResult);
          })
          .catch(() => {
            // Keep actors empty if optional actor filter lookup fails
          });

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
      historyRequestIdRef.current += 1;
    };
  }, [navigate, t.employeeWarehouse.accessDeniedDesc, warehouseId]);

  const refreshWarehouseAfterEdit = useCallback(async () => {
    if (!warehouseId) return;
    const [warehouseResult, stockResult, commodityResult] = await Promise.all([
      getWarehouseById(warehouseId),
      getWarehouseStockDetail(warehouseId),
      getWarehouseCommodities(warehouseId),
    ]);
    setWarehouse(warehouseResult.warehouse);
    setStockDetail(stockResult);
    setAssignedCommodities(commodityResult.commodities);
  }, [warehouseId]);

  useEffect(() => {
    if (!warehouseId || !detailsReady) return;
    const requestId = ++historyRequestIdRef.current;
    const delay = filters.supplier || filters.customer ? 250 : 0;
    const timer = window.setTimeout(() => {
      setIsLoadingHistory(true);
      setHistoryError(null);
      void getWarehouseStockHistory(warehouseId, filters, offset)
        .then((result) => {
          if (historyRequestIdRef.current === requestId) setHistory(result);
        })
        .catch((error: unknown) => {
          if (historyRequestIdRef.current !== requestId) return;
          setHistory(null);
          setHistoryError(
            error instanceof Error ? error.message : t.stockApprovals.stockHistoryError
          );
        })
        .finally(() => {
          if (historyRequestIdRef.current === requestId) setIsLoadingHistory(false);
        });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [detailsReady, filters, offset, t.stockApprovals.stockHistoryError, warehouseId]);

  const updateFilter = (key: keyof WarehouseHistoryFilters, value: string) => {
    setFilters((current) => ({
      ...current,
      [key]: value || undefined,
    }));
    setOffset(0);
  };

  const clearFilters = useCallback(() => {
    setFilters({});
    setDraftFilters({});
    setOffset(0);
  }, []);

  const openFilterModal = useCallback(() => {
    setDraftFilters(filters);
    setIsFilterModalOpen(true);
  }, [filters]);

  const closeFilterModal = useCallback(() => {
    setIsFilterModalOpen(false);
  }, []);

  const applyDraftFilters = useCallback(() => {
    setFilters(draftFilters);
    setOffset(0);
    setIsFilterModalOpen(false);
  }, [draftFilters]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const handleViewport = (event: MediaQueryList | MediaQueryListEvent) => {
      if (event.matches) {
        setIsFilterModalOpen(false);
      }
    };
    handleViewport(mediaQuery);
    mediaQuery.addEventListener('change', handleViewport);
    return () => mediaQuery.removeEventListener('change', handleViewport);
  }, []);

  useEffect(() => {
    if (!isFilterModalOpen) return;

    const { body } = document;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsFilterModalOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFilterModalOpen]);

  const handleExport = useCallback(
    async (format: 'xlsx' | 'pdf') => {
      if (!warehouseId || !warehouse) return;
      setIsExporting(format);
      setExportError(null);
      try {
        const blob = await exportWarehouseStockHistory(warehouseId, filters, format);
        const objectUrl = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        const safeWarehouseName =
          `${warehouse.name}-${warehouse.warehouseCode}`
            .trim()
            .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '-')
            .replace(/\s+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 60) || 'warehouse';
        anchor.download = `${safeWarehouseName}-stock-history-${new Date()
          .toISOString()
          .slice(0, 10)}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
      } catch (error) {
        setExportError(
          `${t.warehouseHistory.exportError} ${error instanceof Error ? error.message : ''
            }`.trim()
        );
      } finally {
        setIsExporting(null);
      }
    },
    [filters, t.warehouseHistory.exportError, warehouse, warehouseId]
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
  const pageSize = history?.pagination.limit || 10;
  const total = history?.pagination.total || 0;
  const start = total === 0 ? 0 : offset + 1;
  const end = Math.min(offset + pageSize, total);
  const visibleActors = actors.filter(
    (actor) => actor.actorRole === 'EMPLOYEE' || actor.actorRole === 'OWNER_ADMIN'
  );
  const activeFilterLabels: string[] = [];
  if (filters.commodityId) {
    const commodityName =
      assignedCommodities.find((commodity) => commodity.commodityId === filters.commodityId)?.name ||
      t.warehouseHistory.allCommodities;
    activeFilterLabels.push(`${t.warehouseHistory.commodityFilter}: ${commodityName}`);
  }
  if (filters.employeeId) {
    const actorName =
      visibleActors.find((actor) => actor.actorUserId === filters.employeeId)?.actorName ||
      t.warehouseHistory.allEmployees;
    activeFilterLabels.push(`${t.warehouseHistory.employeeFilter}: ${actorName}`);
  }
  if (filters.direction) {
    activeFilterLabels.push(
      `${t.stockApprovals.transactionTypeFilter}: ${filters.direction === 'INWARD' ? t.stockApprovals.inward : t.stockApprovals.outward
      }`
    );
  }
  if (filters.fromDate) {
    activeFilterLabels.push(`${t.warehouseHistory.fromDate}: ${filters.fromDate}`);
  }
  if (filters.toDate) {
    activeFilterLabels.push(`${t.warehouseHistory.toDate}: ${filters.toDate}`);
  }
  if (filters.supplier) {
    activeFilterLabels.push(`${t.warehouseHistory.supplierFilter}: ${filters.supplier}`);
  }
  if (filters.customer) {
    activeFilterLabels.push(`${t.warehouseHistory.customerFilter}: ${filters.customer}`);
  }
  const commodityFilterOptions: FloatingSelectOption[] = [
    { value: '', label: t.warehouseHistory.allCommodities },
    ...assignedCommodities.map((commodity) => ({
      value: commodity.commodityId,
      label: commodity.name,
    })),
  ];
  const employeeFilterOptions: FloatingSelectOption[] = [
    { value: '', label: t.warehouseHistory.allEmployees },
    ...visibleActors.map((actor) => ({
      value: actor.actorUserId,
      label: `${actor.actorName} · ${actor.actorRole === 'EMPLOYEE'
        ? t.warehouseHistory.employeeRole
        : t.warehouseHistory.ownerAdminRole
        }`,
    })),
  ];
  const movementFilterOptions: FloatingSelectOption[] = [
    { value: '', label: t.warehouseHistory.allDirections },
    { value: 'INWARD', label: t.stockApprovals.inward },
    { value: 'OUTWARD', label: t.stockApprovals.outward },
  ];

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageHeader
            icon={<WarehouseIcon className="h-6 w-6 text-[#15548A] dark:text-[#38BDF8]" />}
            title={t.employeePortal.warehouseStockDetailsTitle}
            subtitle={t.employeePortal.warehouseStockDetailsSubtitle}
          />
          <Link
            to={ROUTES.OWNER.WAREHOUSES}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E9EF] bg-white px-3 py-2 text-xs font-semibold text-[#202B36] transition-colors hover:border-[#15548A] dark:border-[#374151] dark:bg-[#1F2937] dark:text-[#F3F4F6] dark:hover:border-[#38BDF8]"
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
            {editSuccessMessage && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-[#2F9E44]/30 bg-[#EBFBEE] px-4 py-3 text-sm font-medium text-[#2F9E44] dark:border-[#34D399]/35 dark:bg-[#064E3B]/40 dark:text-[#6EE7B7]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{editSuccessMessage}</span>
              </div>
            )}

            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-6">
              <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <div className="min-w-0">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h1 className="break-words text-xl font-extrabold tracking-tight text-[#202B36] dark:text-[#F3F4F6] sm:text-2xl">
                        {warehouse.name}
                      </h1>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-1 font-mono text-xs font-bold text-[#15548A] dark:border-[#374151] dark:bg-[#182334] dark:text-[#38BDF8]">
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
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                          <MapPin className="h-3.5 w-3.5 text-[#258DB1]" />
                          {locationText}
                        </span>
                        {stockedCommoditiesLabel && (
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                            <Package className="h-3.5 w-3.5 shrink-0 text-[#258DB1]" />
                            <span className="break-words">{stockedCommoditiesLabel}</span>
                          </span>
                        )}
                      </div>
                      {warehouse.address && (
                        <p className="mt-2 max-w-3xl text-sm text-[#64748B] dark:text-[#AAB5C2]">
                          {warehouse.address}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditSuccessMessage(null);
                        setIsEditModalOpen(true);
                      }}
                      aria-label={`${t.warehouses.editWarehouse} ${warehouse.name}`}
                      title={t.warehouses.editWarehouse}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E5E9EF] bg-white text-[#202B36] transition-colors hover:border-[#15548A] hover:text-[#15548A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#258DB1] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6] dark:hover:border-[#38BDF8] dark:hover:text-[#38BDF8]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-4 dark:border-[#374151] sm:grid-cols-2">
                    <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#374151] dark:bg-[#182334]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                          <Users className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#38BDF8]" />
                          <span>{t.warehouses.assignedEmployeesLabel}</span>
                        </span>
                        <span className="shrink-0 text-lg font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                          {warehouse.assignedEmployeeCount ?? assignedEmployees.length}
                        </span>
                      </div>
                      {assignedEmployees.length === 0 ? (
                        <p className="mt-2 border-t border-[#E5E9EF] pt-2 text-xs text-[#64748B] dark:border-[#374151] dark:text-[#AAB5C2]">
                          {t.warehouses.noEmployeesAssigned}
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 border-t border-[#E5E9EF] pt-2 dark:border-[#374151]">
                          {assignedEmployees.map((employee) => (
                            <li
                              key={employee.userId}
                              className="flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="min-w-0 break-words font-medium text-[#202B36] dark:text-[#F3F4F6]">
                                {employee.fullName}
                              </span>
                              {employee.employeeCode && (
                                <span className="shrink-0 font-mono text-[10px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                                  {employee.employeeCode}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#374151] dark:bg-[#182334]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                          <Package className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#38BDF8]" />
                          <span>{t.warehouses.assignedCommoditiesLabel}</span>
                        </span>
                        <span className="shrink-0 text-lg font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                          {assignedCommodities.length}
                        </span>
                      </div>
                      {assignedCommodities.length === 0 ? (
                        <p className="mt-2 border-t border-[#E5E9EF] pt-2 text-xs text-[#64748B] dark:border-[#374151] dark:text-[#AAB5C2]">
                          {t.warehouses.noCommoditiesAssigned}
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5 border-t border-[#E5E9EF] pt-2 dark:border-[#374151]">
                          {assignedCommodities.map((commodity) => (
                            <li
                              key={commodity.commodityId}
                              className="flex items-baseline justify-between gap-2 text-xs"
                            >
                              <span className="min-w-0 break-words font-medium text-[#202B36] dark:text-[#F3F4F6]">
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

                <div className="border-t border-[#E5E9EF] pt-5 dark:border-[#374151] lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <h2 className="mb-4 text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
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
                          <div className="flex flex-col gap-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundImage: capacityColors.cssGradient }}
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
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#374151] dark:bg-[#182334]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                              {t.employeeWarehouse.metricTotalStock}
                            </p>
                            <p
                              className="mt-0.5 text-base font-extrabold tabular-nums"
                              style={{ color: capacityColors.accent }}
                            >
                              {formatStockTonnes(effectiveCapacity.storedKg)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#374151] dark:bg-[#182334]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                              {t.employeePortal.totalCapacityLabel}
                            </p>
                            <p className="mt-0.5 text-base font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                              {formatStockTonnes(effectiveCapacity.totalCapacityKg)}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#374151] dark:bg-[#182334]">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                              {t.employeePortal.emptyCapacityLabel}
                            </p>
                            <p className="mt-0.5 text-base font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B]">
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

            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-6">
              <header className="mb-4 flex items-center gap-2.5">
                <Boxes className="h-5 w-5 text-[#15548A] dark:text-[#38BDF8]" />
                <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {t.warehouses.stockDistributionLabel}
                </h2>
              </header>
              {currentStockCommodities.length === 0 ? (
                <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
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
                          <span className="flex min-w-0 items-center gap-2 font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundImage: levelColors.cssGradient }}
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
                        <div className="h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#374151]">
                          <div
                            className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
                            style={{
                              width: `${Math.max(1, barWidth)}%`,
                              backgroundImage: levelColors.cssGradient,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-4 rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-5">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ArrowDownToLine className="mt-0.5 h-5 w-5 text-[#15548A] dark:text-[#38BDF8]" />
                  <div>
                    <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.warehouseHistory.title}
                    </h2>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                      {t.warehouseHistory.description}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExport('xlsx')}
                    disabled={isExporting !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                  >
                    {isExporting === 'xlsx' ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                    )}
                    {t.warehouseHistory.exportExcel}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExport('pdf')}
                    disabled={isExporting !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200"
                  >
                    {isExporting === 'pdf' ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                    {t.warehouseHistory.exportPdf}
                  </button>
                </div>
              </header>

              {exportError && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {exportError}
                </p>
              )}

              {/* Compact Mobile/Medium Filter Controls (< lg) */}
              {(() => {
                const hasActiveFilters = Object.values(filters).some(Boolean);
                return (
                  <div className="space-y-3 lg:hidden">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={openFilterModal}
                        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-bold shadow-2xs transition-colors ${
                          hasActiveFilters
                            ? 'border-[#15548A] bg-[#15548A]/10 text-[#15548A] dark:border-[#38BDF8] dark:bg-[#258DB1]/20 dark:text-[#38BDF8]'
                            : 'border-[#CBD5E1] bg-white text-[#202B36] hover:border-[#15548A] dark:border-[#475569] dark:bg-[#1F2937] dark:text-[#F3F4F6] dark:hover:border-[#38BDF8]'
                        }`}
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0" />
                        <span>{t.stockHistory.filtersButton}</span>
                        {activeFilterLabels.length > 0 && (
                          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#15548A] px-1.5 text-[10px] font-bold tabular-nums text-white dark:bg-[#258DB1]">
                            {activeFilterLabels.length}
                          </span>
                        )}
                      </button>

                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#DC2626] bg-white px-3 text-xs font-semibold text-[#DC2626] shadow-2xs transition-colors hover:bg-[#DC2626]/12 dark:border-[#F87171] dark:bg-[#1F2937] dark:text-[#FB7185] dark:hover:bg-[#F87171]/16"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{t.warehouseHistory.clearFilters}</span>
                        </button>
                      )}
                    </div>

                    {activeFilterLabels.length > 0 && (
                      <div aria-live="polite" className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                          {t.warehouseHistory.activeFilters}
                        </span>
                        {activeFilterLabels.map((label) => (
                          <span
                            key={label}
                            className="max-w-full break-words rounded-full border border-[#D7DEE7] bg-[#F7F8F7] px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#374151] dark:bg-[#182334] dark:text-[#CBD5E1]"
                          >
                            {label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Desktop Filters Panel (lg+) */}
              <div className="hidden space-y-4 lg:block">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    <span>{t.warehouseHistory.commodityFilter}</span>
                    <FloatingCombobox
                      ariaLabel={t.warehouseHistory.commodityFilter}
                      value={filters.commodityId || ''}
                      onSelectOption={(value) => updateFilter('commodityId', value)}
                      options={commodityFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </div>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.employeeFilter}
                    <FloatingSelect
                      ariaLabel={t.warehouseHistory.employeeFilter}
                      value={filters.employeeId || ''}
                      onChange={(value) => updateFilter('employeeId', value)}
                      options={employeeFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.stockApprovals.transactionTypeFilter}
                    <FloatingSelect
                      ariaLabel={t.stockApprovals.transactionTypeFilter}
                      value={filters.direction || ''}
                      onChange={(value) =>
                        updateFilter('direction', value as 'INWARD' | 'OUTWARD' | '')
                      }
                      options={movementFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </label>
                  <div className="flex items-end justify-end">
                    {(() => {
                      const hasActiveFilters = Object.values(filters).some(Boolean);
                      return (
                        <button
                          type="button"
                          onClick={clearFilters}
                          disabled={!hasActiveFilters}
                          className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                            hasActiveFilters
                              ? 'border-[#DC2626] text-[#DC2626] hover:bg-[#DC2626]/12 dark:border-[#F87171] dark:text-[#FB7185] dark:hover:bg-[#F87171]/16'
                              : 'border-[#D7DEE7] text-[#475569] disabled:opacity-40 dark:border-[#374151] dark:text-[#CBD5E1]'
                          }`}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t.warehouseHistory.clearFilters}
                        </button>
                      );
                    })()}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#374151] sm:grid-cols-2 xl:grid-cols-4">
                  <div className="sm:col-span-2">
                    <p className="mb-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                      {t.warehouseHistory.dateRange}
                    </p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                        <span>{t.warehouseHistory.fromDate}</span>
                        <FloatingDatePicker
                          ariaLabel={t.warehouseHistory.fromDate}
                          value={filters.fromDate || ''}
                          max={filters.toDate}
                          onChange={(nextDate) => updateFilter('fromDate', nextDate)}
                          triggerClassName="h-10 rounded-lg"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                        <span>{t.warehouseHistory.toDate}</span>
                        <FloatingDatePicker
                          ariaLabel={t.warehouseHistory.toDate}
                          value={filters.toDate || ''}
                          min={filters.fromDate}
                          onChange={(nextDate) => updateFilter('toDate', nextDate)}
                          triggerClassName="h-10 rounded-lg"
                        />
                      </div>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#374151] sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.supplierFilter}
                    <input
                      type="search"
                      maxLength={100}
                      value={filters.supplier || ''}
                      onChange={(event) => updateFilter('supplier', event.target.value)}
                      className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.customerFilter}
                    <input
                      type="search"
                      maxLength={100}
                      value={filters.customer || ''}
                      onChange={(event) => updateFilter('customer', event.target.value)}
                      className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                    />
                  </label>
                </div>
              </div>

              {activeFilterLabels.length > 0 && (
                <div
                  aria-live="polite"
                  className="hidden flex-wrap items-center gap-2 lg:flex"
                >
                  <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                    {t.warehouseHistory.activeFilters}
                  </span>
                  {activeFilterLabels.map((label) => (
                    <span
                      key={label}
                      className="max-w-full break-words rounded-full border border-[#D7DEE7] bg-[#F7F8F7] px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#374151] dark:bg-[#182334] dark:text-[#CBD5E1]"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              )}

              {isLoadingHistory ? (
                <WarehouseTransactionHistorySkeleton count={4} />
              ) : historyError ? (
                <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {t.stockApprovals.stockHistoryError} {historyError}
                </div>
              ) : !history || history.transactions.length === 0 ? (
                <p className="py-5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.warehouseHistory.noResults}
                </p>
              ) : (
                <div className="space-y-3">
                  {history.transactions.map((transaction) => {
                    const isReversal = transaction.transactionType === 'REVERSAL';
                    const isReversedOriginal = transaction.status === 'REVERSED';
                    return (
                      <article
                        key={transaction.id}
                        className={`rounded-xl border p-4 ${isReversedOriginal
                          ? 'border-rose-200 bg-rose-50/60 dark:border-rose-900 dark:bg-rose-950/20'
                          : isReversal
                            ? 'border-violet-200 bg-violet-50/50 dark:border-violet-900 dark:bg-violet-950/20'
                            : 'border-[#E5E9EF] bg-white dark:border-[#374151] dark:bg-[#1F2937]'
                          }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                                {transaction.documentNumber}
                              </h3>
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${isReversedOriginal
                                  ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                                  : isReversal
                                    ? 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200'
                                    : transaction.transactionType === 'INWARD'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                                      : 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200'
                                  }`}
                              >
                                {transactionLabel(
                                  transaction.transactionType,
                                  transaction.status,
                                  transaction.reversalOfDocumentNumber,
                                  {
                                    opening: t.warehouseHistory.openingTransaction,
                                    reversal: t.warehouseHistory.reversalTransaction,
                                    reversedOriginal: t.warehouseHistory.reversedOriginal,
                                    inward: t.stockApprovals.inward,
                                    outward: t.stockApprovals.outward,
                                  }
                                )}
                              </span>
                              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                {transaction.status === 'REVERSED'
                                  ? t.warehouseHistory.reversedStatus
                                  : t.warehouseHistory.postedStatus}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                              {transaction.transactionDate}
                              {transaction.vehicleNumber ? ` · ${transaction.vehicleNumber}` : ''}
                            </p>
                          </div>
                          <div className="text-left text-xs sm:text-right">
                            <p className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                              {transaction.actorName}
                            </p>
                            <p className="mt-0.5 text-[#64748B] dark:text-[#AAB5C2]">
                              {transaction.actorRole === 'EMPLOYEE'
                                ? t.warehouseHistory.employeeRole
                                : t.warehouseHistory.ownerAdminRole}
                            </p>
                          </div>
                        </div>
                        {(transaction.supplierName || transaction.customerName) && (
                          <p className="mt-3 text-xs text-[#475569] dark:text-[#CBD5E1]">
                            {transaction.supplierName && (
                              <span>
                                {t.stockApprovals.supplierName}: <strong>{transaction.supplierName}</strong>
                              </span>
                            )}
                            {transaction.supplierName && transaction.customerName && <span> · </span>}
                            {transaction.customerName && (
                              <span>
                                {t.stockApprovals.customerName}: <strong>{transaction.customerName}</strong>
                              </span>
                            )}
                          </p>
                        )}
                        <ul className="mt-3 space-y-1.5 border-t border-[#E5E9EF] pt-3 dark:border-[#374151]">
                          {transaction.entries.map((entry) => (
                            <li
                              key={entry.id}
                              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm"
                            >
                              <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                                {entry.commodityName}
                              </span>
                              <span className="font-bold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                                {entry.enteredQuantity} {entry.enteredUnit}
                                {entry.enteredUnit === 'BAG' && entry.bagWeightKg !== null
                                  ? ` (${entry.bagWeightKg} kg/bag)`
                                  : ''}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </article>
                    );
                  })}
                </div>
              )}

              {history && total > 0 && !historyError && (
                <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#374151]">
                  <button
                    type="button"
                    onClick={() => setOffset(Math.max(0, offset - pageSize))}
                    disabled={isLoadingHistory || offset === 0}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] disabled:opacity-40 dark:text-[#38BDF8]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    {t.stockApprovals.stockHistoryPrevious}
                  </button>
                  <span className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                    {replaceTokens(t.warehouseHistory.resultsSummary, {
                      start: String(start),
                      end: String(end),
                      total: String(total),
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOffset(offset + pageSize)}
                    disabled={isLoadingHistory || offset + pageSize >= total}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] disabled:opacity-40 dark:text-[#38BDF8]"
                  >
                    {t.stockApprovals.stockHistoryNext}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </footer>
              )}
            </section>
          </>
        )}
      </div>

      <EditWarehouseModal
        warehouse={warehouse}
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        onPartialUpdate={refreshWarehouseAfterEdit}
        onSaved={async (message) => {
          setIsEditModalOpen(false);
          setEditSuccessMessage(message);
          await refreshWarehouseAfterEdit();
        }}
      />

      {/* Floating Filters Container for Medium & Small Screens (< lg) */}
      {isFilterModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain lg:hidden"
            onClick={closeFilterModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="warehouse-history-filters-modal-title"
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#475569] dark:bg-[#1F2937] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#38BDF8]/15"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#374151]">
                <div className="min-w-0 space-y-1">
                  <div className="h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
                  <h2
                    id="warehouse-history-filters-modal-title"
                    className="truncate text-sm font-extrabold tracking-tight text-[#202B36] dark:text-[#F3F4F6]"
                  >
                    {t.stockHistory.filtersModalTitle}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeFilterModal}
                  aria-label={t.workspace.closeMenu}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#374151] dark:bg-[#182334] dark:text-[#AAB5C2] dark:hover:bg-[#374151] dark:hover:text-[#F3F4F6]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 pb-6 dashboard-scrollbar">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    <span>{t.warehouseHistory.commodityFilter}</span>
                    <FloatingCombobox
                      ariaLabel={t.warehouseHistory.commodityFilter}
                      value={draftFilters.commodityId || ''}
                      onSelectOption={(value) =>
                        setDraftFilters((current) => ({
                          ...current,
                          commodityId: value || undefined,
                        }))
                      }
                      options={commodityFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </div>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.employeeFilter}
                    <FloatingSelect
                      ariaLabel={t.warehouseHistory.employeeFilter}
                      value={draftFilters.employeeId || ''}
                      onChange={(value) =>
                        setDraftFilters((current) => ({
                          ...current,
                          employeeId: value || undefined,
                        }))
                      }
                      options={employeeFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.stockApprovals.transactionTypeFilter}
                    <FloatingSelect
                      ariaLabel={t.stockApprovals.transactionTypeFilter}
                      value={draftFilters.direction || ''}
                      onChange={(value) =>
                        setDraftFilters((current) => ({
                          ...current,
                          direction: (value as 'INWARD' | 'OUTWARD') || undefined,
                        }))
                      }
                      options={movementFilterOptions}
                      triggerClassName="h-10 rounded-lg"
                    />
                  </label>

                  <div className="hidden sm:block" aria-hidden="true" />

                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    <span>{t.warehouseHistory.fromDate}</span>
                    <FloatingDatePicker
                      ariaLabel={t.warehouseHistory.fromDate}
                      value={draftFilters.fromDate || ''}
                      max={draftFilters.toDate}
                      onChange={(nextDate) =>
                        setDraftFilters((current) => ({
                          ...current,
                          fromDate: nextDate || undefined,
                        }))
                      }
                      triggerClassName="h-10 rounded-lg"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    <span>{t.warehouseHistory.toDate}</span>
                    <FloatingDatePicker
                      ariaLabel={t.warehouseHistory.toDate}
                      value={draftFilters.toDate || ''}
                      min={draftFilters.fromDate}
                      onChange={(nextDate) =>
                        setDraftFilters((current) => ({
                          ...current,
                          toDate: nextDate || undefined,
                        }))
                      }
                      triggerClassName="h-10 rounded-lg"
                    />
                  </div>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.supplierFilter}
                    <input
                      type="search"
                      maxLength={100}
                      value={draftFilters.supplier || ''}
                      onChange={(event) =>
                        setDraftFilters((current) => ({
                          ...current,
                          supplier: event.target.value || undefined,
                        }))
                      }
                      className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                    {t.warehouseHistory.customerFilter}
                    <input
                      type="search"
                      maxLength={100}
                      value={draftFilters.customer || ''}
                      onChange={(event) =>
                        setDraftFilters((current) => ({
                          ...current,
                          customer: event.target.value || undefined,
                        }))
                      }
                      className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                    />
                  </label>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#E5E9EF] px-4 py-3 dark:border-[#374151]">
                {Object.values(draftFilters).some(Boolean) ? (
                  <button
                    type="button"
                    onClick={() => setDraftFilters({})}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DC2626] px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/12 dark:border-[#F87171] dark:text-[#FB7185] dark:hover:bg-[#F87171]/16"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t.warehouseHistory.clearFilters}</span>
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeFilterModal}
                    className="h-9 rounded-xl border border-[#E5E9EF] bg-white px-3.5 text-xs font-semibold text-[#202B36] transition-colors hover:bg-[#F7F8F7] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6] dark:hover:bg-[#1F2937]"
                  >
                    {t.warehouses.cancelButton}
                  </button>
                  <button
                    type="button"
                    onClick={applyDraftFilters}
                    className="h-9 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796]"
                  >
                    {t.stockHistory.applyFilters}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </WorkspaceLayout>
  );
};
