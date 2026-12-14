import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowLeft,
  Boxes,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  MapPin,
  Package,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Users,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { useTranslation } from '../../i18n/LanguageContext';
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
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [stockDetail, setStockDetail] = useState<WarehouseStockDetailResponse | null>(null);
  const [assignedCommodities, setAssignedCommodities] = useState<WarehouseCommodity[]>([]);
  const [actors, setActors] = useState<WarehouseHistoryActor[]>([]);
  const [history, setHistory] = useState<WarehouseHistoryPage | null>(null);
  const [filters, setFilters] = useState<WarehouseHistoryFilters>(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [isLoadingDetails, setIsLoadingDetails] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isExporting, setIsExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [detailsReady, setDetailsReady] = useState(false);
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

        const [warehouseResult, stockResult, commodityResult, actorResult] = await Promise.all([
          getWarehouseById(warehouseId),
          getWarehouseStockDetail(warehouseId),
          getWarehouseCommodities(warehouseId),
          getWarehouseHistoryActors(warehouseId),
        ]);
        if (!active) return;
        setWarehouse(warehouseResult.warehouse);
        setStockDetail(stockResult);
        setAssignedCommodities(commodityResult.commodities);
        setActors(actorResult);
        setDetailsReady(true);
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

  useEffect(() => {
    if (!warehouseId || !detailsReady) return;
    const requestId = ++historyRequestIdRef.current;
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
    }, 250);
    return () => window.clearTimeout(timer);
  }, [detailsReady, filters, offset, t.stockApprovals.stockHistoryError, warehouseId]);

  const updateFilter = (key: keyof WarehouseHistoryFilters, value: string) => {
    setFilters((current) => ({
      ...current,
      [key]: value || undefined,
    }));
    setOffset(0);
  };

  const clearFilters = () => {
    setFilters({});
    setOffset(0);
  };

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
        anchor.download = `${warehouse.warehouseCode}-stock-history.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
      } catch (error) {
        setExportError(
          `${t.warehouseHistory.exportError} ${
            error instanceof Error ? error.message : ''
          }`.trim()
        );
      } finally {
        setIsExporting(null);
      }
    },
    [filters, t.warehouseHistory.exportError, warehouse, warehouseId]
  );

  const assignedEmployees = warehouse?.assignedEmployees || [];
  const stockByCommodity = new Map(
    (stockDetail?.commodities || []).map((commodity) => [commodity.commodityId, commodity])
  );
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

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageHeader
            icon={<WarehouseIcon className="h-6 w-6 text-[#15548A] dark:text-[#38BDF8]" />}
            title={warehouse?.name || t.employeePortal.warehouseStockDetailsTitle}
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
          <div role="status" className="rounded-2xl border border-[#E5E9EF] bg-white p-8 text-sm text-[#64748B] dark:border-[#374151] dark:bg-[#1F2937] dark:text-[#AAB5C2]">
            {t.stockApprovals.loading}
          </div>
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
            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-1 font-mono text-xs font-bold text-[#15548A] dark:border-[#374151] dark:bg-[#182334] dark:text-[#38BDF8]">
                      {warehouse.warehouseCode}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/70 bg-amber-50/70 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                      <Package className="h-3.5 w-3.5 text-[#F4B51B]" />
                      {warehouse.storageFocus || t.warehouses.generalStorage}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                      <MapPin className="h-3.5 w-3.5 text-[#258DB1]" />
                      {locationText}
                    </span>
                  </div>
                  <h1 className="text-xl font-extrabold tracking-tight text-[#202B36] dark:text-[#F3F4F6] sm:text-2xl">
                    {warehouse.name}
                  </h1>
                  {warehouse.address && (
                    <p className="max-w-3xl text-sm text-[#64748B] dark:text-[#AAB5C2]">
                      {warehouse.address}
                    </p>
                  )}
                </div>
                <div className="grid min-w-[13rem] grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#374151] dark:bg-[#182334]">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                      {t.warehouses.assignedEmployeesLabel}
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-xl font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                      <Users className="h-4 w-4 text-[#15548A] dark:text-[#38BDF8]" />
                      {warehouse.assignedEmployeeCount ?? assignedEmployees.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#374151] dark:bg-[#182334]">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                      {t.warehouses.assignedCommoditiesLabel}
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-xl font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                      <Package className="h-4 w-4 text-[#15548A] dark:text-[#38BDF8]" />
                      {assignedCommodities.length}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-5 dark:border-[#374151] sm:grid-cols-3">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeeWarehouse.metricTotalStock}
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                    {formatStockTonnes(stockDetail.totals.totalStockKg)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeePortal.totalCapacityLabel}
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                    {warehouse.totalCapacityKg === null
                      ? t.stockApprovals.notProvided
                      : formatStockTonnes(warehouse.totalCapacityKg)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeePortal.emptyCapacityLabel}
                  </p>
                  <p className="mt-1 text-lg font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B]">
                    {stockDetail.totals.emptyCapacityKg === null
                      ? t.stockApprovals.notProvided
                      : formatStockTonnes(stockDetail.totals.emptyCapacityKg)}
                  </p>
                </div>
              </div>
            </section>

            <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <article className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937]">
                <header className="mb-4 flex items-center gap-2.5">
                  <Users className="h-5 w-5 text-[#15548A] dark:text-[#38BDF8]" />
                  <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    {t.warehouses.assignedEmployeesLabel}
                  </h2>
                </header>
                {assignedEmployees.length === 0 ? (
                  <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.warehouses.noEmployeesAssigned}
                  </p>
                ) : (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {assignedEmployees.map((employee) => (
                      <li
                        key={employee.userId}
                        className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2.5 dark:border-[#374151] dark:bg-[#182334]"
                      >
                        <span className="truncate text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                          {employee.fullName}
                        </span>
                        {employee.employeeCode && (
                          <span className="shrink-0 font-mono text-xs font-bold text-[#15548A] dark:text-[#38BDF8]">
                            {employee.employeeCode}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937]">
                <header className="mb-4 flex items-center gap-2.5">
                  <Boxes className="h-5 w-5 text-[#15548A] dark:text-[#38BDF8]" />
                  <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    {t.employeePortal.liveBalancesTitle}
                  </h2>
                </header>
                {assignedCommodities.length === 0 ? (
                  <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.warehouses.noCommoditiesAssigned}
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
                    {assignedCommodities.map((commodity) => {
                      const balance = stockByCommodity.get(commodity.commodityId);
                      return (
                        <li
                          key={commodity.commodityId}
                          className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                        >
                          <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                            <Package className="h-4 w-4 shrink-0 text-[#258DB1]" />
                            <span className="truncate">{commodity.name}</span>
                          </span>
                          <span className="shrink-0 text-sm font-bold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                            {formatStockTonnes(balance?.availableQuantityKg || 0)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.warehouseHistory.commodityFilter}
                  <select
                    value={filters.commodityId || ''}
                    onChange={(event) => updateFilter('commodityId', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                  >
                    <option value="">{t.warehouseHistory.allCommodities}</option>
                    {assignedCommodities.map((commodity) => (
                      <option key={commodity.commodityId} value={commodity.commodityId}>
                        {commodity.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.warehouseHistory.employeeFilter}
                  <select
                    value={filters.employeeId || ''}
                    onChange={(event) => updateFilter('employeeId', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                  >
                    <option value="">{t.warehouseHistory.allEmployees}</option>
                    {visibleActors.map((actor) => (
                      <option key={actor.actorUserId} value={actor.actorUserId}>
                        {actor.actorName} ·{' '}
                        {actor.actorRole === 'EMPLOYEE'
                          ? t.warehouseHistory.employeeRole
                          : t.warehouseHistory.ownerAdminRole}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.stockApprovals.transactionTypeFilter}
                  <select
                    value={filters.direction || ''}
                    onChange={(event) =>
                      updateFilter('direction', event.target.value as 'INWARD' | 'OUTWARD' | '')
                    }
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                  >
                    <option value="">{t.warehouseHistory.allDirections}</option>
                    <option value="INWARD">{t.stockApprovals.inward}</option>
                    <option value="OUTWARD">{t.stockApprovals.outward}</option>
                  </select>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={clearFilters}
                    disabled={Object.values(filters).every((value) => !value)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#D7DEE7] px-3 text-xs font-semibold text-[#475569] hover:border-[#15548A] disabled:opacity-40 dark:border-[#374151] dark:text-[#CBD5E1] dark:hover:border-[#38BDF8]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t.warehouseHistory.clearFilters}
                  </button>
                </div>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.warehouseHistory.fromDate}
                  <input
                    type="date"
                    value={filters.fromDate || ''}
                    onChange={(event) => updateFilter('fromDate', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {t.warehouseHistory.toDate}
                  <input
                    type="date"
                    value={filters.toDate || ''}
                    onChange={(event) => updateFilter('toDate', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6]"
                  />
                </label>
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

              {isLoadingHistory ? (
                <p role="status" className="py-5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.stockApprovals.stockHistoryLoading}
                </p>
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
                        className={`rounded-xl border p-4 ${
                          isReversedOriginal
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
                                className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                                  isReversedOriginal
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
    </WorkspaceLayout>
  );
};
