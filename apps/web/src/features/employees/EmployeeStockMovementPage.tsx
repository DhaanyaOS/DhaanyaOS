import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  Package,
  RefreshCw,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingCombobox, FloatingComboboxOption } from '../../components/FloatingCombobox';
import { StockMovementPageSkeleton } from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import {
  getStockOverview,
  getStockSubmission,
  StockOverviewResponse,
  WarehouseCommodity,
} from '../../lib/api';
import { EmployeeStockEntry } from './EmployeeStockEntry';
import { formatStockTonnes, useEmployeeAccess } from './useEmployeeWorkspace';

export const EmployeeStockMovementPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const [searchParams, setSearchParams] = useSearchParams();
  const { business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const [overview, setOverview] = useState<StockOverviewResponse | null>(null);
  const [stockError, setStockError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(
    () => searchParams.get('warehouseId') || ''
  );
  const [pendingEditId, setPendingEditId] = useState<string | null>(
    () => searchParams.get('editSubmissionId')
  );

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) {
      setStockError(null);
    }
    try {
      const data = await getStockOverview();
      setOverview(data);
      setStockError(null);
    } catch (err) {
      if (!silent) {
        setStockError(err instanceof Error ? err.message : t.auth.genericError);
      }
    }
  }, [t.auth.genericError]);

  useEffect(() => {
    if (!business) return;
    void loadOverview(false);
  }, [business, loadOverview]);

  useQueryTagSync(
    ['stock:overview', 'warehouses', 'commodities'],
    () => loadOverview(true),
    { enabled: Boolean(business), pollIntervalMs: 25_000 }
  );

  const warehouses = useMemo(
    () => overview?.warehouseSummary || [],
    [overview?.warehouseSummary]
  );

  // Sync URL query params (warehouseId / editSubmissionId) with available assigned warehouses
  useEffect(() => {
    if (!business || warehouses.length === 0) return;

    const urlEditId = searchParams.get('editSubmissionId');
    const urlWhId = searchParams.get('warehouseId');

    if (urlEditId) {
      setPendingEditId(urlEditId);
      if (urlWhId && warehouses.some((w) => w.id === urlWhId)) {
        setSelectedWarehouseId(urlWhId);
        return;
      }

      let cancelled = false;
      void getStockSubmission(urlEditId)
        .then((detail) => {
          if (cancelled) return;
          const whId = detail.submission.warehouse_id;
          if (warehouses.some((w) => w.id === whId)) {
            setSelectedWarehouseId(whId);
          }
        })
        .catch(() => {
          // Fallback to default warehouse selection if lookup fails
        });
      return () => {
        cancelled = true;
      };
    }

    if (urlWhId && warehouses.some((w) => w.id === urlWhId)) {
      setSelectedWarehouseId(urlWhId);
      return;
    }

    if (!selectedWarehouseId || !warehouses.some((w) => w.id === selectedWarehouseId)) {
      setSelectedWarehouseId(warehouses[0].id);
    }
  }, [business, searchParams, selectedWarehouseId, warehouses]);

  const selectedWarehouse = useMemo(
    () => warehouses.find((w) => w.id === selectedWarehouseId) || warehouses[0] || null,
    [selectedWarehouseId, warehouses]
  );

  const assignedCommoditiesForEntry = useMemo<WarehouseCommodity[]>(() => {
    if (!selectedWarehouse) return [];
    return selectedWarehouse.commodities.map((c) => ({
      assignmentId: `${selectedWarehouse.id}:${c.commodityId}`,
      commodityId: c.commodityId,
      warehouseId: selectedWarehouse.id,
      name: c.name,
      isActive: c.isActive,
      assignedAt: c.updatedAt || '',
    }));
  }, [selectedWarehouse]);

  const handleWarehouseChange = useCallback(
    (nextWarehouseId: string) => {
      setSelectedWarehouseId(nextWarehouseId);
      setPendingEditId(null);
      setSearchParams(
        (prevParams) => {
          const nextParams = new URLSearchParams(prevParams);
          nextParams.set('warehouseId', nextWarehouseId);
          nextParams.delete('editSubmissionId');
          return nextParams;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  const handleEditStarted = useCallback(() => {
    setPendingEditId(null);
    setSearchParams(
      (prevParams) => {
        if (!prevParams.has('editSubmissionId')) return prevParams;
        const nextParams = new URLSearchParams(prevParams);
        nextParams.delete('editSubmissionId');
        return nextParams;
      },
      { replace: true }
    );
  }, [setSearchParams]);

  const isLoading = isAccessLoading || (!overview && !stockError && !accessError);
  const combinedError = accessError || stockError;

  const warehouseOptions = useMemo<FloatingComboboxOption[]>(
    () =>
      warehouses.map((wh) => ({
        value: wh.id,
        label: `${wh.warehouseCode} — ${wh.name}`,
        keywords: `${wh.warehouseCode} ${wh.name}`,
      })),
    [warehouses]
  );

  const headerIcon = useMemo(
    () => <ArrowLeftRight className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const warehouseSelector = useMemo(
    () =>
      !isLoading && !combinedError && warehouses.length > 0 && selectedWarehouse ? (
        <div className="flex flex-col gap-1.5 rounded-xl border-2 border-[#15548A] p-3 text-xs font-semibold text-[#475569] dark:border-[#3D7AB3] dark:text-[#D1D5DB]">
          <label
            htmlFor="stock-movement-warehouse"
            className="flex items-center gap-1.5 font-bold text-[#202B36] dark:text-[#ECEEF2]"
          >
            <WarehouseIcon className="w-4 h-4 text-[#15548A] dark:text-[#6BA3D6]" />
            <span>{portal.selectWarehouseLabel}</span>
          </label>
          <FloatingCombobox
            id="stock-movement-warehouse"
            ariaLabel={portal.selectWarehouseLabel}
            allowClear={false}
            mutedPlaceholder
            placeholder={portal.selectWarehouseLabel}
            value={selectedWarehouse.id}
            onSelectOption={(nextId) => {
              if (nextId) handleWarehouseChange(nextId);
            }}
            options={warehouseOptions}
            triggerClassName="h-10 border-[#15548A]/40 dark:border-[#3D7AB3]/50"
            inputClassName="font-semibold"
          />
        </div>
      ) : null,
    [
      combinedError,
      handleWarehouseChange,
      isLoading,
      portal.selectWarehouseLabel,
      selectedWarehouse,
      warehouseOptions,
      warehouses.length,
    ]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={portal.stockMovementTitle}
          subtitle={portal.stockMovementSubtitle}
        />

        {isLoading ? (
          <StockMovementPageSkeleton />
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
              onClick={() => {
                setIsRetrying(true);
                const task = accessError ? retryAccess() : loadOverview();
                void Promise.resolve(task).finally(() => setIsRetrying(false));
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isRetrying ? t.workspace.retryingButton : t.employeeHome.retryButton}</span>
            </button>
          </div>
        ) : (
          <>

            {!selectedWarehouse ? (
              <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-[#D4A039]">
                  <Clock className="w-7 h-7" />
                </div>
                <div className="max-w-md space-y-1.5">
                  <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {t.employeeHome.pendingWarehouseTitle}
                  </h2>
                  <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                    {portal.noAssignedWarehousesActionHint}
                  </p>
                </div>
              </section>
            ) : (
              <div key={selectedWarehouse.id} className="space-y-6 dhaanya-page-enter">
                {/* Live Stock Strip for Selected Warehouse */}
                <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                      <span>{portal.currentWarehouseStockTitle}</span>
                    </span>
                    <span className="text-xs font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                      {t.employeeWarehouse.metricTotalStock}: {formatStockTonnes(selectedWarehouse.totalStockKg)}
                    </span>
                  </div>

                  {selectedWarehouse.commodities.length === 0 ? (
                    <p className="text-xs italic text-[#64748B] dark:text-[#9CA3AF]">
                      {t.employeeWarehouse.noCommoditiesAssigned}
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {selectedWarehouse.commodities.map((comm) => (
                        <div
                          key={comm.commodityId}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-xs"
                        >
                          <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                            {comm.name}
                          </span>
                          <span className="font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                            {formatStockTonnes(comm.availableQuantityKg)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {business && (
                  <EmployeeStockEntry
                    key={selectedWarehouse.id}
                    businessId={business.id}
                    warehouseId={selectedWarehouse.id}
                    warehouseName={selectedWarehouse.name}
                    warehouseSelector={warehouseSelector}
                    assignedCommodities={assignedCommoditiesForEntry}
                    initialEditSubmissionId={pendingEditId}
                    onEditStarted={handleEditStarted}
                    onSubmissionMutated={() => void loadOverview()}
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
