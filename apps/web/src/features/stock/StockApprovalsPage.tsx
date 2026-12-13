import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { useAutoLoadMore } from '../../hooks/useAutoLoadMore';
import {
  SubmissionDetailSkeleton,
  SubmissionListRowsSkeleton,
  SubmissionsMasterDetailSkeleton,
} from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { StockDirectEntryForm } from './StockDirectEntryForm';
import {
  approveStockSubmission,
  getCommodities,
  getCurrentBusiness,
  getEmployees,
  getStockSubmission,
  getStockSubmissionReviews,
  getStockSubmissions,
  getWarehouses,
  rejectStockSubmission,
  restoreStockSubmission,
  BusinessData,
  EmployeesListResponse,
  StockSubmissionDetail,
  StockSubmissionReviewHistory,
  StockSubmissionStatus,
  StockSubmissionStatusFilter,
  StockTransactionReview,
  StockTransactionSubmission,
  BusinessCommodity,
  Warehouse,
  StockPriceUnit,
} from '../../lib/api';

type ViewMode = 'queue' | 'history';
type TransactionTypeFilter = 'ALL' | 'INWARD' | 'OUTWARD';

const PAGE_SIZE = 25;

interface StockApprovalsToolbarProps {
  view: ViewMode;
  onViewChange: (nextView: ViewMode) => void;
  warehouseFilter: string;
  onWarehouseFilterChange: (nextValue: string) => void;
  warehouseOptions: FloatingSelectOption[];
  transactionTypeFilter: TransactionTypeFilter;
  onTransactionTypeFilterChange: (nextValue: TransactionTypeFilter) => void;
  typeOptions: FloatingSelectOption[];
  historyStatus: StockSubmissionStatusFilter;
  onHistoryStatusChange: (nextValue: StockSubmissionStatusFilter) => void;
  statusOptions: FloatingSelectOption[];
  pendingTabLabel: string;
  historyTabLabel: string;
  warehouseFilterLabel: string;
  transactionTypeFilterLabel: string;
  statusFilterLabel: string;
}

const StockApprovalsToolbar = React.memo<StockApprovalsToolbarProps>(
  ({
    view,
    onViewChange,
    warehouseFilter,
    onWarehouseFilterChange,
    warehouseOptions,
    transactionTypeFilter,
    onTransactionTypeFilterChange,
    typeOptions,
    historyStatus,
    onHistoryStatusChange,
    statusOptions,
    pendingTabLabel,
    historyTabLabel,
    warehouseFilterLabel,
    transactionTypeFilterLabel,
    statusFilterLabel,
  }) => (
    <div className="flex flex-wrap items-center gap-2 border-b border-[#E5E9EF] pb-3 dark:border-[#374151]">
      <button
        type="button"
        aria-pressed={view === 'queue'}
        onClick={() => onViewChange('queue')}
        className={`min-h-9 rounded-md px-3 text-sm font-semibold ${
          view === 'queue'
            ? 'bg-[#15548A] text-white dark:bg-[#258DB1]'
            : 'text-[#475569] hover:bg-[#F1F5F9] dark:text-[#CBD5E1] dark:hover:bg-[#182334]'
        }`}
      >
        {pendingTabLabel}
      </button>
      <button
        type="button"
        aria-pressed={view === 'history'}
        onClick={() => onViewChange('history')}
        className={`min-h-9 rounded-md px-3 text-sm font-semibold ${
          view === 'history'
            ? 'bg-[#15548A] text-white dark:bg-[#258DB1]'
            : 'text-[#475569] hover:bg-[#F1F5F9] dark:text-[#CBD5E1] dark:hover:bg-[#182334]'
        }`}
      >
        {historyTabLabel}
      </button>

      <div className="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
        <FloatingSelect
          ariaLabel={warehouseFilterLabel}
          value={warehouseFilter}
          onChange={onWarehouseFilterChange}
          options={warehouseOptions}
          className="min-w-44 flex-1 sm:flex-none"
          triggerClassName="h-9 rounded-md text-xs text-[#334155] dark:text-[#E2E8F0]"
        />
        <FloatingSelect
          ariaLabel={transactionTypeFilterLabel}
          value={transactionTypeFilter}
          onChange={(nextValue) =>
            onTransactionTypeFilterChange(nextValue as TransactionTypeFilter)
          }
          options={typeOptions}
          className="min-w-36"
          triggerClassName="h-9 rounded-md text-xs text-[#334155] dark:text-[#E2E8F0]"
        />
        {view === 'history' && (
          <FloatingSelect
            ariaLabel={statusFilterLabel}
            value={historyStatus}
            onChange={(nextValue) =>
              onHistoryStatusChange(nextValue as StockSubmissionStatusFilter)
            }
            options={statusOptions}
            className="min-w-40"
            triggerClassName="h-9 rounded-md text-xs text-[#334155] dark:text-[#E2E8F0]"
          />
        )}
      </div>
    </div>
  )
);

function statusClasses(status: StockSubmissionStatus): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
    case 'APPROVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
    case 'REJECTED':
      return 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200';
    case 'WITHDRAWN':
      return 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
  }
}

function getApprovedPriceChanges(review: StockTransactionReview): Array<{
  commodityId: string;
  before: string | null;
  after: string | null;
}> {
  if (review.event_type !== 'APPROVED') return [];
  const beforeItems = review.before_snapshot?.items;
  const afterItems = review.after_snapshot?.items;
  if (!Array.isArray(beforeItems) || !Array.isArray(afterItems)) return [];

  const itemKey = (item: unknown): string | null =>
    item && typeof item === 'object' && 'id' in item && typeof item.id === 'string'
      ? item.id
      : null;
  const formatPrice = (item: unknown): string | null => {
    if (!item || typeof item !== 'object' || !('price_per_unit' in item) || !('price_unit' in item)) return null;
    const price = item.price_per_unit;
    const unit = item.price_unit;
    if ((typeof price !== 'string' && typeof price !== 'number') || typeof unit !== 'string') return null;
    return `₹${Number(price).toFixed(4)} / ${unit}`;
  };
  const beforeById = new Map(beforeItems.map((item) => [itemKey(item), formatPrice(item)]));

  return afterItems.flatMap((item) => {
    if (!item || typeof item !== 'object' || !('commodity_id' in item) || typeof item.commodity_id !== 'string') return [];
    const id = itemKey(item);
    if (!id) return [];
    const before = beforeById.get(id) ?? null;
    const after = formatPrice(item);
    if (before === after) return [];
    return [{ commodityId: item.commodity_id, before, after }];
  });
}

export const StockApprovalsPage: React.FC = () => {
  const { t } = useTranslation();
  const copy = t.stockApprovals;
  const navigate = useNavigate();

  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>([]);
  const [employees, setEmployees] = useState<EmployeesListResponse['employees']>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('queue');
  const [historyStatus, setHistoryStatus] = useState<StockSubmissionStatusFilter>('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [transactionTypeFilter, setTransactionTypeFilter] = useState<TransactionTypeFilter>('ALL');
  const [submissions, setSubmissions] = useState<StockTransactionSubmission[]>([]);
  const [pageOffset, setPageOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const [submissionsLoaded, setSubmissionsLoaded] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [detail, setDetail] = useState<StockSubmissionDetail | null>(null);
  const [reviewHistory, setReviewHistory] = useState<StockSubmissionReviewHistory | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [action, setAction] = useState<'approve' | 'reject' | 'restore' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmedPrices, setConfirmedPrices] = useState<Record<string, { pricePerUnit: string; priceUnit: StockPriceUnit | '' }>>({});

  useEffect(() => {
    let mounted = true;
    async function loadWorkspace() {
      setPageLoading(true);
      setPageError(null);
      try {
        const result = await getCurrentBusiness();
        if (!mounted) return;
        if (!result?.hasBusiness || !result.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }
        const role = result.business.role.toUpperCase();
        if (role !== 'OWNER' && role !== 'ADMIN') {
          navigate(getRoleHomeRoute(role), { replace: true });
          return;
        }
        // Progressive stage 1: unlock page shell & tabs immediately so submissions can load in parallel
        setBusiness(result.business);
        setPageLoading(false);

        // Progressive stage 2: load filter/name enrichment lookups concurrently with initial submissions
        const [warehouseResult, employeeResult, commodityResult] = await Promise.all([
          getWarehouses(),
          getEmployees(),
          getCommodities(),
        ]);
        if (!mounted) return;
        setWarehouses(warehouseResult.warehouses);
        setEmployees(employeeResult.employees);
        setCommodities(commodityResult.commodities);
      } catch (error) {
        if (mounted) {
          setPageError(error instanceof Error ? error.message : copy.workspaceLoadError);
          setPageLoading(false);
        }
      }
    }
    void loadWorkspace();
    return () => { mounted = false; };
  }, [copy.workspaceLoadError, navigate]);

  const loadSubmissions = useCallback(async (offset: number, append: boolean) => {
    setListLoading(true);
    setListError(null);
    try {
      const page = await getStockSubmissions({
        status: view === 'queue' ? 'PENDING_APPROVAL' : historyStatus,
        warehouseId: warehouseFilter === 'ALL' ? undefined : warehouseFilter,
        transactionType: transactionTypeFilter === 'ALL' ? undefined : transactionTypeFilter,
        limit: PAGE_SIZE,
        offset,
      });
      setSubmissions((current) => append ? [...current, ...page.submissions] : page.submissions);
      setTotal(page.pagination.total);
      setPageOffset(offset + page.submissions.length);
      if (!append && selectedIdRef.current && !page.submissions.some((submission) => submission.id === selectedIdRef.current)) {
        setSelectedId(null);
        setDetail(null);
        setReviewHistory(null);
      }
    } catch (error) {
      setListError(error instanceof Error ? error.message : copy.listLoadError);
    } finally {
      setListLoading(false);
      setSubmissionsLoaded(true);
    }
  }, [copy.listLoadError, historyStatus, transactionTypeFilter, view, warehouseFilter]);

  useEffect(() => {
    if (!business) return;
    void loadSubmissions(0, false);
  }, [business, loadSubmissions]);

  const employeeNames = useMemo(
    () => new Map(employees.map((employee) => [employee.userId, employee.fullName])),
    [employees]
  );
  const warehouseNames = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name])),
    [warehouses]
  );

  const loadDetail = async (submissionId: string) => {
    setSelectedId(submissionId);
    setDetailLoading(true);
    setDetailError(null);
    setActionError(null);
    setActionSuccess(null);
    setRejecting(false);
    setRejectionReason('');
    try {
      const [submissionDetail, history] = await Promise.all([
        getStockSubmission(submissionId),
        getStockSubmissionReviews(submissionId),
      ]);
      setDetail(submissionDetail);
      setConfirmedPrices(Object.fromEntries(submissionDetail.items.map((item) => [
        item.id,
        {
          pricePerUnit: item.price_per_unit === null ? '' : String(item.price_per_unit),
          priceUnit: item.price_unit || '',
        },
      ])));
      setReviewHistory(history);
    } catch (error) {
      setDetail(null);
      setReviewHistory(null);
      setDetailError(error instanceof Error ? error.message : copy.detailLoadError);
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshAfterAction = async (submissionId: string) => {
    await loadSubmissions(0, false);
    await loadDetail(submissionId);
  };

  const performAction = async (nextAction: 'approve' | 'reject' | 'restore') => {
    if (!selectedId) return;
    if (nextAction === 'reject' && !rejectionReason.trim()) {
      setActionError(copy.reasonRequired);
      return;
    }
    if (nextAction === 'approve' && detail?.items.some((item) => {
      const current = confirmedPrices[item.id] || { pricePerUnit: '', priceUnit: '' };
      return current.pricePerUnit.trim() !== ''
        && (!/^\d+(?:\.\d{1,4})?$/.test(current.pricePerUnit.trim())
          || Number(current.pricePerUnit) <= 0
          || !current.priceUnit);
    })) {
      setActionError(copy.priceError);
      return;
    }
    setAction(nextAction);
    setActionError(null);
    setActionSuccess(null);
    try {
      if (nextAction === 'approve') {
        const priceOverrides = (detail?.items || []).map((item) => {
          const current = confirmedPrices[item.id] || { pricePerUnit: '', priceUnit: '' };
          const pricePerUnit = current.pricePerUnit.trim();
          return {
            submissionItemId: item.id,
            pricePerUnit: pricePerUnit || null,
            priceUnit: pricePerUnit ? current.priceUnit || null : null,
          };
        });
        await approveStockSubmission(selectedId, priceOverrides);
      }
      if (nextAction === 'reject') await rejectStockSubmission(selectedId, rejectionReason.trim());
      if (nextAction === 'restore') await restoreStockSubmission(selectedId);
      setActionSuccess(nextAction === 'approve'
        ? copy.approveSuccess
        : nextAction === 'reject'
          ? copy.rejectSuccess
          : copy.restoreSuccess);
      setRejecting(false);
      setRejectionReason('');
      await refreshAfterAction(selectedId);
    } catch (error) {
      const apiError = error as Error & { code?: string; status?: number };
      setActionError(apiError.status === 409 || apiError.code === '55000'
        ? copy.alreadyReviewed
        : apiError.message || copy.actionError);
      await loadSubmissions(0, false);
    } finally {
      setAction(null);
    }
  };

  const hasMore = pageOffset < total;
  const autoLoadSentinelRef = useAutoLoadMore({
    enabled: hasMore && !pageLoading,
    isLoading: listLoading,
    onLoadMore: () => void loadSubmissions(pageOffset, true),
    rootRef: listContainerRef,
  });
  const selectedSubmission = detail?.submission || submissions.find((submission) => submission.id === selectedId) || null;

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setReviewHistory(null);
    setDetailError(null);
    setRejecting(false);
    setRejectionReason('');
  }, []);

  const submissionDetailContent = detailLoading ? (
    <SubmissionDetailSkeleton />
  ) : detailError ? (
    <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{detailError}</p>
  ) : !detail || !selectedSubmission ? (
    <p className="p-6 text-sm text-[#64748B] dark:text-[#AAB5C2]">{copy.selectSubmission}</p>
  ) : (
    <div className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClasses(selectedSubmission.status)}`}>{copy.statusLabels[selectedSubmission.status]}</span>
          <span className="text-xs font-bold text-[#334155] dark:text-[#CBD5E1]">{selectedSubmission.transaction_type === 'INWARD' ? copy.inward : copy.outward}</span>
          <span className="text-xs text-[#64748B] dark:text-[#AAB5C2]">{selectedSubmission.transaction_date}</span>
        </div>
        <dl className="grid grid-cols-1 gap-x-3 gap-y-2 text-xs sm:grid-cols-2">
          <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.employee}</dt><dd className="break-all font-semibold text-[#202B36] dark:text-[#F3F4F6]">{employeeNames.get(selectedSubmission.submitted_by) || selectedSubmission.submitted_by}</dd></div>
          <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.warehouse}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{warehouseNames.get(selectedSubmission.warehouse_id) || selectedSubmission.warehouse_id}</dd></div>
          <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.referenceNumber}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.reference_number || copy.notProvided}</dd></div>
          <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.vehicleNumber}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.vehicle_number || copy.notProvided}</dd></div>
          {selectedSubmission.transaction_type === 'INWARD' ? (
            <>
              <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.supplierName}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.sender_name || copy.notProvided}</dd></div>
              <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.supplierCity}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.sender_city || copy.notProvided}</dd></div>
            </>
          ) : (
            <>
              <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.customerName}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.receiver_name || copy.notProvided}</dd></div>
              <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.customerCity}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{selectedSubmission.receiver_city || copy.notProvided}</dd></div>
            </>
          )}
          <div><dt className="text-[#64748B] dark:text-[#AAB5C2]">{copy.submittedAt}</dt><dd className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">{new Date(selectedSubmission.submitted_at).toLocaleString()}</dd></div>
        </dl>
        {selectedSubmission.notes && <p className="whitespace-pre-wrap text-xs text-[#475569] dark:text-[#CBD5E1]"><strong>{copy.notes}:</strong> {selectedSubmission.notes}</p>}
        {selectedSubmission.rejection_reason && <p className="rounded-md bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200"><strong>{copy.rejectionReason}:</strong> {selectedSubmission.rejection_reason}</p>}
      </div>

      <div className="p-4">
        <h3 className="mb-2 text-xs font-bold uppercase text-[#64748B] dark:text-[#AAB5C2]">{copy.commodityLines}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[10px] uppercase text-[#64748B] dark:text-[#AAB5C2]"><tr><th className="py-2 pr-2">{copy.commodity}</th><th className="py-2 pr-2">{copy.quantity}</th><th className="py-2 pr-2">{copy.unit}</th><th className="py-2 pr-2 text-right">{copy.normalizedKg}</th><th className="py-2">{copy.pricePerUnit}</th></tr></thead>
            <tbody className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
              {detail.items.map((item) => {
                const quantity = Number(item.entered_quantity);
                const factor = item.entered_unit === 'KG' ? 1
                  : item.entered_unit === 'QUINTAL' ? 100
                    : item.entered_unit === 'METRIC_TONNE' ? 1000
                      : Number(item.bag_weight_kg || 0);
                const normalized = Math.round(quantity * factor * 1000) / 1000;
                const price = confirmedPrices[item.id] || {
                  pricePerUnit: item.price_per_unit === null ? '' : String(item.price_per_unit),
                  priceUnit: item.price_unit || '',
                };
                return (
                  <tr key={item.id}>
                    <td className="py-2 pr-2 font-semibold text-[#202B36] dark:text-[#F3F4F6]">{commodities.find((commodity) => commodity.id === item.commodity_id)?.name || item.commodity_id.slice(0, 8)}</td>
                    <td className="py-2 pr-2 tabular-nums">{quantity}</td>
                    <td className="py-2 pr-2">{item.entered_unit}{item.entered_unit === 'BAG' ? ` (${item.bag_weight_kg} kg)` : ''}</td>
                    <td className="py-2 text-right tabular-nums">{formatStockTonnes(normalized)}</td>
                    <td className="py-2 pl-2">
                      {selectedSubmission.status === 'PENDING_APPROVAL' ? (
                        <div className="flex min-w-44 flex-col gap-1">
                          <div className="flex gap-1">
                            <input
                              aria-label={`${copy.pricePerUnit} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                              type="number"
                              min="0.0001"
                              step="0.0001"
                              inputMode="decimal"
                              value={price.pricePerUnit}
                              onChange={(event) => setConfirmedPrices((current) => ({
                                ...current,
                                [item.id]: { ...price, pricePerUnit: event.target.value },
                              }))}
                              className="h-8 w-24 rounded border border-[#D7DEE7] bg-white px-2 text-xs text-[#202B36] dark:border-[#374151] dark:bg-[#182334] dark:text-white"
                            />
                            <FloatingSelect
                              ariaLabel={`${copy.priceUnit} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                              value={price.priceUnit}
                              placeholder={copy.selectPriceUnit}
                              onChange={(value) => setConfirmedPrices((current) => ({
                                ...current,
                                [item.id]: { ...price, priceUnit: value as StockPriceUnit | '' },
                              }))}
                              options={[
                                { value: 'KG', label: 'KG' },
                                { value: 'QUINTAL', label: 'QUINTAL' },
                                { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
                                { value: 'BAG', label: 'BAG' },
                              ]}
                              triggerClassName="h-8 min-w-28 rounded text-[10px] dark:bg-[#182334]"
                            />
                          </div>
                          {price.pricePerUnit.trim() ? (
                            <span className="text-[10px] font-semibold text-[#15548A] dark:text-[#7DD3FC]">
                              ₹{price.pricePerUnit} / {price.priceUnit || copy.selectPriceUnit}
                            </span>
                          ) : <span className="text-[10px] text-[#64748B] dark:text-[#AAB5C2]">{copy.notProvided}</span>}
                          {price.pricePerUnit.trim() && (!/^\d+(?:\.\d{1,4})?$/.test(price.pricePerUnit.trim()) || Number(price.pricePerUnit) <= 0 || !price.priceUnit) ? (
                            <span className="text-[10px] text-red-700 dark:text-red-300">{copy.priceError}</span>
                          ) : null}
                        </div>
                      ) : item.price_per_unit !== null && item.price_unit ? (
                        <span className="whitespace-nowrap tabular-nums">₹{Number(item.price_per_unit).toFixed(4)} / {item.price_unit}</span>
                      ) : <span className="text-[#64748B] dark:text-[#AAB5C2]">{copy.notProvided}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3 p-4">
        {actionSuccess && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{actionSuccess}</p>}
        {actionError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{actionError}</p>}
        {selectedSubmission.status === 'PENDING_APPROVAL' && (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(action)} onClick={() => void performAction('approve')} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                {action === 'approve' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{copy.approve}
              </button>
              <button type="button" disabled={Boolean(action)} onClick={() => { setRejecting((current) => !current); setActionError(null); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-red-200 px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/30">
                <X className="h-3.5 w-3.5" />{copy.reject}
              </button>
            </div>
            {rejecting && (
              <form onSubmit={(event) => { event.preventDefault(); void performAction('reject'); }} className="space-y-2">
                <label className="block text-xs font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  {copy.rejectionReason}
                  <textarea required value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} rows={2} className="mt-1.5 w-full resize-y rounded-md border border-[#D7DEE7] bg-white px-3 py-2 text-sm text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#374151] dark:bg-[#182334] dark:text-white" />
                </label>
                <button type="submit" disabled={Boolean(action) || !rejectionReason.trim()} className="min-h-9 rounded-md bg-red-700 px-3 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50">
                  {action === 'reject' ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : null}{copy.confirmReject}
                </button>
              </form>
            )}
          </>
        )}
        {selectedSubmission.status === 'REJECTED' && (
          <button type="button" disabled={Boolean(action)} onClick={() => void performAction('restore')} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#374151] dark:text-[#7DD3FC] dark:hover:bg-[#182334]">
            {action === 'restore' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}{copy.restore}
          </button>
        )}
      </div>

      <div className="p-4">
        <h3 className="mb-2 text-xs font-bold uppercase text-[#64748B] dark:text-[#AAB5C2]">{copy.reviewHistory}</h3>
        {!reviewHistory?.reviews.length ? (
          <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">{copy.noReviews}</p>
        ) : (
          <ol className="space-y-2">
            {reviewHistory.reviews.map((review: StockTransactionReview) => (
              <li key={review.id} className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-[#258DB1]/40 pl-3 text-xs">
                <span className="font-semibold text-[#334155] dark:text-[#CBD5E1]">{copy.reviewEventLabels[review.event_type]}</span>
                <time className="text-[#64748B] dark:text-[#AAB5C2]">{new Date(review.created_at).toLocaleString()}</time>
                {getApprovedPriceChanges(review).map((change) => (
                  <p key={`${review.id}-${change.commodityId}`} className="w-full text-[#475569] dark:text-[#CBD5E1]">
                    {copy.priceChanges}: {commodities.find((commodity) => commodity.id === change.commodityId)?.name || change.commodityId.slice(0, 8)} — {change.before || copy.notProvided} → {change.after || copy.notProvided}
                  </p>
                ))}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );

  const warehouseOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'ALL', label: copy.allWarehouses },
      ...warehouses.map((warehouse) => ({
        value: warehouse.id,
        label: warehouse.name,
      })),
    ],
    [copy.allWarehouses, warehouses]
  );

  const typeOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'ALL', label: copy.allTypes },
      { value: 'INWARD', label: copy.inward },
      { value: 'OUTWARD', label: copy.outward },
    ],
    [copy.allTypes, copy.inward, copy.outward]
  );

  const statusOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'ALL', label: copy.allStatuses },
      { value: 'APPROVED', label: copy.statusLabels.APPROVED },
      { value: 'REJECTED', label: copy.statusLabels.REJECTED },
      { value: 'WITHDRAWN', label: copy.statusLabels.WITHDRAWN },
      { value: 'PENDING_APPROVAL', label: copy.statusLabels.PENDING_APPROVAL },
    ],
    [
      copy.allStatuses,
      copy.statusLabels.APPROVED,
      copy.statusLabels.PENDING_APPROVAL,
      copy.statusLabels.REJECTED,
      copy.statusLabels.WITHDRAWN,
    ]
  );

  const headerIcon = useMemo(
    () => <ClipboardCheck className="h-7 w-7 text-[#15548A] dark:text-[#38BDF8]" />,
    []
  );

  const headerEyebrow = useMemo(
    () => (
      <div className="mb-1.5 inline-flex items-center gap-2 text-xs font-bold uppercase text-[#15548A] dark:text-[#7DD3FC]">
        <span>{copy.eyebrow}</span>
      </div>
    ),
    [copy.eyebrow]
  );

  const headerRoleBadge = useMemo(
    () =>
      business?.role ? (
        <span className="rounded-md border border-[#D7DEE7] px-2.5 py-1 text-xs font-bold text-[#475569] dark:border-[#374151] dark:text-[#CBD5E1]">
          {business.role}
        </span>
      ) : null,
    [business?.role]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          eyebrow={headerEyebrow}
          icon={headerIcon}
          title={copy.title}
          subtitle={copy.description}
          actions={headerRoleBadge}
        />

        {pageLoading ? (
          <SubmissionsMasterDetailSkeleton />
        ) : pageError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">{pageError}</div>
        ) : (
          <>
            <StockApprovalsToolbar
              view={view}
              onViewChange={setView}
              warehouseFilter={warehouseFilter}
              onWarehouseFilterChange={setWarehouseFilter}
              warehouseOptions={warehouseOptions}
              transactionTypeFilter={transactionTypeFilter}
              onTransactionTypeFilterChange={setTransactionTypeFilter}
              typeOptions={typeOptions}
              historyStatus={historyStatus}
              onHistoryStatusChange={setHistoryStatus}
              statusOptions={statusOptions}
              pendingTabLabel={copy.pendingTab}
              historyTabLabel={copy.historyTab}
              warehouseFilterLabel={copy.warehouseFilter}
              transactionTypeFilterLabel={copy.transactionTypeFilter}
              statusFilterLabel={copy.statusFilter}
            />

            {listError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{listError}</p>}
            {actionSuccess && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">{actionSuccess}</p>}

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:items-start">
              <section className="min-w-0 flex flex-col max-h-[65dvh] lg:max-h-[calc(100dvh-16rem)] rounded-lg border border-[#E5E9EF] bg-white dark:border-[#374151] dark:bg-[#1F2937] overflow-hidden">
                <div className="flex shrink-0 items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#374151]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">{view === 'queue' ? copy.pendingTab : copy.historyTab}</h2>
                  <span className="text-xs tabular-nums text-[#64748B] dark:text-[#AAB5C2]">{total}</span>
                </div>
                <div ref={listContainerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {(listLoading || !submissionsLoaded) && submissions.length === 0 ? (
                    <SubmissionListRowsSkeleton count={4} />
                  ) : submissions.length === 0 ? (
                    <p className="p-6 text-sm text-[#64748B] dark:text-[#AAB5C2]">{view === 'queue' ? copy.emptyQueue : copy.emptyHistory}</p>
                  ) : (
                    <ul className="divide-y divide-[#E5E9EF] dark:divide-[#374151]">
                      {submissions.map((submission) => (
                        <li key={submission.id}>
                          <button
                            type="button"
                            onClick={() => void loadDetail(submission.id)}
                            aria-current={selectedId === submission.id ? 'true' : undefined}
                            className={`w-full px-4 py-3 text-left transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#182334] ${selectedId === submission.id ? 'bg-sky-50 dark:bg-sky-950/20' : ''}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClasses(submission.status)}`}>{copy.statusLabels[submission.status]}</span>
                                <span className="text-xs font-bold text-[#202B36] dark:text-[#F3F4F6]">{submission.transaction_type === 'INWARD' ? copy.inward : copy.outward}</span>
                              </div>
                              <time className="text-[11px] text-[#64748B] dark:text-[#AAB5C2]">{submission.submitted_at.slice(0, 10)}</time>
                            </div>
                            <div className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-xs sm:grid-cols-2">
                              <span className="truncate text-[#334155] dark:text-[#CBD5E1]">{copy.employee}: {employeeNames.get(submission.submitted_by) || submission.submitted_by.slice(0, 8)}</span>
                              <span className="truncate text-[#334155] dark:text-[#CBD5E1]">{copy.warehouse}: {warehouseNames.get(submission.warehouse_id) || submission.warehouse_id.slice(0, 8)}</span>
                              <span className="text-[#64748B] dark:text-[#AAB5C2]">{copy.date}: {submission.transaction_date}</span>
                              {submission.reference_number && <span className="truncate text-[#64748B] dark:text-[#AAB5C2]">{submission.reference_number}</span>}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {hasMore && (
                    <div ref={autoLoadSentinelRef} className="border-t border-[#E5E9EF] p-3 text-center dark:border-[#374151]">
                      <button type="button" disabled={listLoading} onClick={() => void loadSubmissions(pageOffset, true)} className="min-h-9 rounded-md px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F1F5F9] disabled:opacity-50 dark:text-[#7DD3FC] dark:hover:bg-[#182334]">
                        {listLoading ? <Loader2 className="inline h-4 w-4 animate-spin" /> : copy.loadMore}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 rounded-lg border border-[#E5E9EF] bg-white dark:border-[#374151] dark:bg-[#1F2937] overflow-hidden">
                <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#374151]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">{copy.detailsTitle}</h2>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {submissionDetailContent}
                </div>
              </section>
            </div>

            <FloatingDetailModal
              isOpen={Boolean(selectedId)}
              title={copy.detailsTitle}
              closeLabel={t.workspace.closeMenu}
              onClose={handleCloseDetail}
            >
              {submissionDetailContent}
            </FloatingDetailModal>
            <StockDirectEntryForm warehouses={warehouses} commodities={commodities} />
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
