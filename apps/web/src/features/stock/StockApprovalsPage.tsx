import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ClipboardCheck,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingCombobox, FloatingComboboxOption } from '../../components/FloatingCombobox';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  buildStockSummaryFromSubmission,
  StockActionSummaryCard,
  StockActionSummaryData,
} from './StockActionSummaryCard';
import { useAutoLoadMore } from '../../hooks/useAutoLoadMore';
import {
  SubmissionDetailSkeleton,
  SubmissionListRowsSkeleton,
  SubmissionsMasterDetailSkeleton,
} from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { useSupportView } from '../../lib/supportMode';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { CommodityLineDetailCard } from './CommodityLinesDetailList';
import { EditedByOwnerTag, OwnerFieldDiff, OwnerRemarkBox } from './OwnerEditBadge';
import { OwnerEditSubmissionModal } from './OwnerEditSubmissionModal';
import {
  buildCommodityLineOwnerDiff,
  SubmissionRemovedLinesNotice,
  SubmissionReviewTimeline,
} from './SubmissionAuditPanels';
import { computeOwnerEditDiffSummary } from './ownerEditDiff';
import { computeStockLineTotalPrice } from './stock-entry-totals';
import {
  computeActualWeightKg,
  getApprovedActualWeightChanges,
  isValidPositiveDecimal,
  resolveItemWeights,
} from './stock-weights';
import {
  approveStockSubmission,
  getCommodities,
  getCurrentBusiness,
  getEmployees,
  getStockSubmission,
  getStockSubmissionReviews,
  getStockSubmissions,
  getWarehouses,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  peekCachedEmployees,
  peekCachedStockSubmissions,
  peekCachedWarehouses,
  rejectStockSubmission,
  BusinessData,
  EmployeesListResponse,
  StockActualWeightUnit,
  StockSubmissionDetail,
  StockSubmissionReviewHistory,
  StockSubmissionStatus,
  StockTransactionReview,
  StockTransactionSubmission,
  BusinessCommodity,
  Warehouse,
  StockPriceUnit,
} from '../../lib/api';

type TransactionTypeFilter = 'ALL' | 'INWARD' | 'OUTWARD';

const PAGE_SIZE = 25;

const typedNumberInputProps = {
  onWheel: (event: React.WheelEvent<HTMLInputElement>) => {
    event.currentTarget.blur();
  },
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
    }
  },
};

interface StockApprovalsToolbarProps {
  pendingCount: number;
  warehouseFilter: string;
  onWarehouseFilterChange: (nextValue: string) => void;
  warehouseOptions: FloatingComboboxOption[];
  transactionTypeFilter: TransactionTypeFilter;
  onTransactionTypeFilterChange: (nextValue: TransactionTypeFilter) => void;
  typeOptions: FloatingSelectOption[];
  pendingTitleLabel: string;
  warehouseFilterLabel: string;
  transactionTypeFilterLabel: string;
}

const StockApprovalsToolbar = React.memo<StockApprovalsToolbarProps>(
  ({
    pendingCount,
    warehouseFilter,
    onWarehouseFilterChange,
    warehouseOptions,
    transactionTypeFilter,
    onTransactionTypeFilterChange,
    typeOptions,
    pendingTitleLabel,
    warehouseFilterLabel,
    transactionTypeFilterLabel,
  }) => (
    <div className="flex flex-wrap items-center gap-3 border-b border-[#E5E9EF] pb-3 dark:border-[#2A2F38]">
      <div className="inline-flex items-center gap-2 rounded-md bg-[#15548A] px-3 py-1.5 text-sm font-semibold text-white dark:bg-[#2C313A]">
        <span>{pendingTitleLabel}</span>
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold tabular-nums">
          {pendingCount}
        </span>
      </div>

      <div className="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
        <FloatingCombobox
          ariaLabel={warehouseFilterLabel}
          value={warehouseFilter}
          allValue="ALL"
          onSelectOption={onWarehouseFilterChange}
          options={warehouseOptions}
          className="min-w-48 flex-1 sm:flex-none"
          triggerClassName="h-9 rounded-md"
          inputClassName="text-xs text-[#334155] dark:text-[#E2E8F0]"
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
  const { isSupportView } = useSupportView();
  const copy = t.stockApprovals;
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedWarehousesRes = peekCachedWarehouses();
  const cachedCommoditiesRes = peekCachedCommodities();
  const cachedEmployeesRes = peekCachedEmployees();
  const cachedInitialPage = peekCachedStockSubmissions({
    status: 'PENDING_APPROVAL',
    limit: PAGE_SIZE,
    offset: 0,
  });

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehousesRes?.warehouses || []);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(
    cachedCommoditiesRes?.commodities || []
  );
  const [employees, setEmployees] = useState<EmployeesListResponse['employees']>(
    cachedEmployeesRes?.employees || []
  );
  const [pageLoading, setPageLoading] = useState(!cachedBusiness);
  const [pageError, setPageError] = useState<string | null>(null);

  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [transactionTypeFilter, setTransactionTypeFilter] = useState<TransactionTypeFilter>('ALL');
  const [submissions, setSubmissions] = useState<StockTransactionSubmission[]>(
    cachedInitialPage?.submissions || []
  );
  const [pageOffset, setPageOffset] = useState(cachedInitialPage?.submissions.length || 0);
  const [total, setTotal] = useState(cachedInitialPage?.pagination.total || 0);
  const [submissionsLoaded, setSubmissionsLoaded] = useState(Boolean(cachedInitialPage));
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
  const [action, setAction] = useState<'approve' | 'reject' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvalRemark, setApprovalRemark] = useState('');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<{
    title: string;
    message: string;
    tone?: 'success' | 'warning' | 'danger';
    summary: StockActionSummaryData;
  } | null>(null);
  const [confirmedPrices, setConfirmedPrices] = useState<Record<string, {
    pricePerUnit: string;
    priceUnit: StockPriceUnit | '';
    actualWeight: string;
    actualWeightUnit: StockActualWeightUnit | '';
  }>>({});

  useEffect(() => {
    let mounted = true;
    async function loadWorkspace() {
      if (!peekCachedCurrentBusiness()?.business) {
        setPageLoading(true);
      }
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

  const loadSubmissions = useCallback(async (offset: number, append: boolean, silent = false) => {
    const queryFilters = {
      status: 'PENDING_APPROVAL' as const,
      warehouseId: warehouseFilter === 'ALL' ? undefined : warehouseFilter,
      transactionType: transactionTypeFilter === 'ALL' ? undefined : transactionTypeFilter,
      limit: PAGE_SIZE,
      offset,
    };
    if (!silent && (append || !peekCachedStockSubmissions(queryFilters))) {
      setListLoading(true);
    }
    if (!silent) {
      setListError(null);
    }
    try {
      const page = await getStockSubmissions(queryFilters);
      setSubmissions((current) => append ? [...current, ...page.submissions] : page.submissions);
      setTotal(page.pagination.total);
      setPageOffset(offset + page.submissions.length);
      setListError(null);
      if (!append && selectedIdRef.current && !page.submissions.some((submission) => submission.id === selectedIdRef.current)) {
        setSelectedId(null);
        setDetail(null);
        setReviewHistory(null);
      }
    } catch (error) {
      if (!silent) {
        setListError(error instanceof Error ? error.message : copy.listLoadError);
      }
    } finally {
      setListLoading(false);
      setSubmissionsLoaded(true);
    }
  }, [copy.listLoadError, transactionTypeFilter, warehouseFilter]);

  useEffect(() => {
    if (!business) return;
    void loadSubmissions(0, false);
  }, [business, loadSubmissions]);

  const refreshApprovalLookups = useCallback(async () => {
    try {
      const [warehouseResult, employeeResult, commodityResult] = await Promise.all([
        getWarehouses(),
        getEmployees(),
        getCommodities(),
      ]);
      setWarehouses(warehouseResult.warehouses);
      setEmployees(employeeResult.employees);
      setCommodities(commodityResult.commodities);
    } catch {
      // Keep existing lookup labels during background sync.
    }
  }, []);

  useQueryTagSync(
    ['stock:submissions'],
    () => loadSubmissions(0, false, true),
    { enabled: Boolean(business), pollIntervalMs: 20_000 }
  );

  useQueryTagSync(
    ['warehouses', 'employees', 'commodities'],
    refreshApprovalLookups,
    { enabled: Boolean(business) }
  );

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
    setApprovalRemark('');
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
          actualWeight: item.actual_weight === null || item.actual_weight === undefined ? '' : String(item.actual_weight),
          actualWeightUnit: item.actual_weight_unit || '',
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

  const refreshAfterAction = async () => {
    await loadSubmissions(0, false);
  };

  const performAction = async (nextAction: 'approve' | 'reject') => {
    if (!selectedId) return;
    if (nextAction === 'reject' && !rejectionReason.trim()) {
      setActionError(copy.reasonRequired);
      return;
    }
    if (nextAction === 'approve' && detail?.items.some((item) => {
      const current = confirmedPrices[item.id] || { pricePerUnit: '', priceUnit: '', actualWeight: '', actualWeightUnit: '' };
      return current.pricePerUnit.trim() !== ''
        && (!/^\d+(?:\.\d{1,4})?$/.test(current.pricePerUnit.trim())
          || Number(current.pricePerUnit) <= 0
          || !current.priceUnit);
    })) {
      setActionError(copy.priceError);
      return;
    }
    if (nextAction === 'approve' && detail?.items.some((item) => {
      const current = confirmedPrices[item.id] || { pricePerUnit: '', priceUnit: '', actualWeight: '', actualWeightUnit: '' };
      return current.actualWeight.trim() !== ''
        && (!isValidPositiveDecimal(current.actualWeight, 3, 1_000_000) || !current.actualWeightUnit);
    })) {
      setActionError(copy.actualWeightError);
      return;
    }
    setAction(nextAction);
    setActionError(null);
    setActionSuccess(null);
    try {
      const commodityNameMap = new Map(commodities.map((c) => [c.id, c.name]));
      if (nextAction === 'approve') {
        const priceOverrides = (detail?.items || []).map((item) => {
          const current = confirmedPrices[item.id] || { pricePerUnit: '', priceUnit: '', actualWeight: '', actualWeightUnit: '' };
          const pricePerUnit = current.pricePerUnit.trim();
          const actualWeight = current.actualWeight.trim();
          return {
            submissionItemId: item.id,
            pricePerUnit: pricePerUnit || null,
            priceUnit: pricePerUnit ? current.priceUnit || null : null,
            actualWeight: actualWeight || null,
            actualWeightUnit: actualWeight ? current.actualWeightUnit || null : null,
          };
        });
        const trimmedRemark = approvalRemark.trim();
        const result = await approveStockSubmission(selectedId, priceOverrides, trimmedRemark || null);
        const targetSub = result?.submission || detail?.submission;
        const resolvedItems =
          Array.isArray(result?.items) && result.items.length > 0
            ? result.items
            : detail?.items || [];
        if (targetSub) {
          setActionSuccess({
            title: copy.actionAlertTitles.APPROVED,
            message: copy.approveSuccess,
            tone: 'success',
            summary: buildStockSummaryFromSubmission({
              actionLabel: copy.reviewEventLabels.APPROVED,
              actionBadgeTone: 'emerald',
              submission: targetSub,
              items: resolvedItems,
              warehouseName: warehouseNames.get(targetSub.warehouse_id) || targetSub.warehouse_id.slice(0, 8),
              commodityNames: commodityNameMap,
              actorName: employeeNames.get(targetSub.submitted_by) || targetSub.submitted_by.slice(0, 8),
              documentNumber: result?.transaction?.document_number || null,
              noteOrReasonLabel: trimmedRemark ? copy.ownerRemarkLabel : copy.notes,
              noteOrReasonText: trimmedRemark || targetSub.notes,
              noteOrReasonTone: trimmedRemark ? 'amber' : 'neutral',
              partyLabels: {
                supplierLabel: copy.supplierName,
                customerLabel: copy.customerName,
              },
            }),
          });
        }
      }
      if (nextAction === 'reject') {
        const trimmedReason = rejectionReason.trim();
        const result = await rejectStockSubmission(selectedId, trimmedReason);
        const targetSub = result?.submission || detail?.submission;
        const resolvedItems =
          Array.isArray(result?.items) && result.items.length > 0
            ? result.items
            : detail?.items || [];
        if (targetSub) {
          setActionSuccess({
            title: copy.actionAlertTitles.REJECTED,
            message: copy.rejectSuccess,
            tone: 'danger',
            summary: buildStockSummaryFromSubmission({
              actionLabel: copy.reviewEventLabels.REJECTED,
              actionBadgeTone: 'rose',
              submission: targetSub,
              items: resolvedItems,
              warehouseName: warehouseNames.get(targetSub.warehouse_id) || targetSub.warehouse_id.slice(0, 8),
              commodityNames: commodityNameMap,
              actorName: employeeNames.get(targetSub.submitted_by) || targetSub.submitted_by.slice(0, 8),
              noteOrReasonLabel: copy.rejectionReason,
              noteOrReasonText: trimmedReason,
              noteOrReasonTone: 'rose',
              partyLabels: {
                supplierLabel: copy.supplierName,
                customerLabel: copy.customerName,
              },
            }),
          });
        }
      }
      setRejecting(false);
      setRejectionReason('');
      setApprovalRemark('');
      await refreshAfterAction();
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
  const diffSummary = useMemo(
    () => computeOwnerEditDiffSummary(reviewHistory?.reviews, selectedSubmission, detail?.items),
    [detail?.items, reviewHistory?.reviews, selectedSubmission]
  );

  const resolveCommodityName = useCallback(
    (commodityId: string) =>
      commodities.find((commodity) => commodity.id === commodityId)?.name ||
      commodityId.slice(0, 8),
    [commodities]
  );

  const resolveWarehouseName = useCallback(
    (whId: string) => warehouseNames.get(whId) || whId.slice(0, 8),
    [warehouseNames]
  );

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setReviewHistory(null);
    setDetailError(null);
    setRejecting(false);
    setRejectionReason('');
    setApprovalRemark('');
    setIsEditModalOpen(false);
  }, []);

  const submissionDetailContent = detailLoading ? (
    <SubmissionDetailSkeleton />
  ) : detailError ? (
    <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">{detailError}</p>
  ) : !detail || !selectedSubmission ? (
    (listLoading || !submissionsLoaded) && submissions.length === 0 ? (
      <SubmissionDetailSkeleton />
    ) : (
      <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.selectSubmission}</p>
    )
  ) : (
    <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClasses(selectedSubmission.status)}`}>{copy.statusLabels[selectedSubmission.status]}</span>
          {(selectedSubmission.edited_by_owner || diffSummary?.hasOwnerEdits) && (
            <EditedByOwnerTag label={copy.editedByOwnerTag} />
          )}
          <span className="text-xs font-bold text-[#334155] dark:text-[#D1D5DB]">{selectedSubmission.transaction_type === 'INWARD' ? copy.inward : copy.outward}</span>
          <span className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{selectedSubmission.transaction_date}</span>
        </div>
        {diffSummary?.fields.transactionType.changed && (
          <OwnerFieldDiff
            editedLabel={copy.editedByOwnerTag}
            originalLabel={copy.originalLabel}
            modifiedLabel={copy.modifiedLabel}
            before={diffSummary.fields.transactionType.before === 'INWARD' ? copy.inward : copy.outward}
            after={diffSummary.fields.transactionType.after === 'INWARD' ? copy.inward : copy.outward}
            notProvidedLabel={copy.notProvided}
          />
        )}
        <dl className="grid grid-cols-1 gap-x-3 gap-y-2 text-xs sm:grid-cols-2">
          <div><dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.employee}</dt><dd className="break-all font-semibold text-[#202B36] dark:text-[#ECEEF2]">{employeeNames.get(selectedSubmission.submitted_by) || selectedSubmission.submitted_by}</dd></div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.warehouse}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {warehouseNames.get(selectedSubmission.warehouse_id) || selectedSubmission.warehouse_id}
              {diffSummary?.fields.warehouse.changed && (
                <OwnerFieldDiff
                  editedLabel={copy.editedByOwnerTag}
                  originalLabel={copy.originalLabel}
                  modifiedLabel={copy.modifiedLabel}
                  before={diffSummary.fields.warehouse.before ? resolveWarehouseName(diffSummary.fields.warehouse.before) : null}
                  after={diffSummary.fields.warehouse.after ? resolveWarehouseName(diffSummary.fields.warehouse.after) : null}
                  notProvidedLabel={copy.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.referenceNumber}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedSubmission.reference_number || copy.notProvided}
              {diffSummary?.fields.referenceNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={copy.editedByOwnerTag}
                  originalLabel={copy.originalLabel}
                  modifiedLabel={copy.modifiedLabel}
                  before={diffSummary.fields.referenceNumber.before}
                  after={diffSummary.fields.referenceNumber.after}
                  notProvidedLabel={copy.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.vehicleNumber}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedSubmission.vehicle_number || copy.notProvided}
              {diffSummary?.fields.vehicleNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={copy.editedByOwnerTag}
                  originalLabel={copy.originalLabel}
                  modifiedLabel={copy.modifiedLabel}
                  before={diffSummary.fields.vehicleNumber.before}
                  after={diffSummary.fields.vehicleNumber.after}
                  notProvidedLabel={copy.notProvided}
                />
              )}
            </dd>
          </div>
          {selectedSubmission.transaction_type === 'INWARD' ? (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.supplierName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.sender_name || copy.notProvided}
                  {diffSummary?.fields.senderName.changed && (
                    <OwnerFieldDiff
                      editedLabel={copy.editedByOwnerTag}
                      originalLabel={copy.originalLabel}
                      modifiedLabel={copy.modifiedLabel}
                      before={diffSummary.fields.senderName.before}
                      after={diffSummary.fields.senderName.after}
                      notProvidedLabel={copy.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.supplierCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.sender_city || copy.notProvided}
                  {diffSummary?.fields.senderCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={copy.editedByOwnerTag}
                      originalLabel={copy.originalLabel}
                      modifiedLabel={copy.modifiedLabel}
                      before={diffSummary.fields.senderCity.before}
                      after={diffSummary.fields.senderCity.after}
                      notProvidedLabel={copy.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.customerName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.receiver_name || copy.notProvided}
                  {diffSummary?.fields.receiverName.changed && (
                    <OwnerFieldDiff
                      editedLabel={copy.editedByOwnerTag}
                      originalLabel={copy.originalLabel}
                      modifiedLabel={copy.modifiedLabel}
                      before={diffSummary.fields.receiverName.before}
                      after={diffSummary.fields.receiverName.after}
                      notProvidedLabel={copy.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.customerCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.receiver_city || copy.notProvided}
                  {diffSummary?.fields.receiverCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={copy.editedByOwnerTag}
                      originalLabel={copy.originalLabel}
                      modifiedLabel={copy.modifiedLabel}
                      before={diffSummary.fields.receiverCity.before}
                      after={diffSummary.fields.receiverCity.after}
                      notProvidedLabel={copy.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          )}
          <div><dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.submittedAt}</dt><dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">{new Date(selectedSubmission.submitted_at).toLocaleString()}</dd></div>
        </dl>
        {(selectedSubmission.notes || diffSummary?.fields.notes.changed) && (
          <div className="space-y-1">
            <p className="whitespace-pre-wrap text-xs text-[#475569] dark:text-[#D1D5DB]">
              <strong>{copy.notes}:</strong> {selectedSubmission.notes || copy.notProvided}
            </p>
            {diffSummary?.fields.notes.changed && (
              <OwnerFieldDiff
                editedLabel={copy.editedByOwnerTag}
                originalLabel={copy.originalLabel}
                modifiedLabel={copy.modifiedLabel}
                before={diffSummary.fields.notes.before}
                after={diffSummary.fields.notes.after}
                notProvidedLabel={copy.notProvided}
              />
            )}
          </div>
        )}
        {(selectedSubmission.owner_remark || diffSummary?.latestRemark) && (
          <OwnerRemarkBox
            title={copy.ownerRemarkLabel}
            remark={(selectedSubmission.owner_remark || diffSummary?.latestRemark)!}
            editedAt={selectedSubmission.last_edited_at || diffSummary?.lastEditedAt}
          />
        )}
        {selectedSubmission.rejection_reason && <p className="rounded-md bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200"><strong>{copy.rejectionReason}:</strong> {selectedSubmission.rejection_reason}</p>}
      </div>

      <div className="p-4">
        <h3 className="mb-2.5 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">
          {copy.commodityLines}
        </h3>
        <div className="space-y-2.5">
          {detail.items.map((item, idx) => {
            const quantity = Number(item.entered_quantity);
            const commodityName = resolveCommodityName(item.commodity_id);
            const lineOwnerDiff = buildCommodityLineOwnerDiff(diffSummary, idx, resolveCommodityName);
            const price = confirmedPrices[item.id] || {
              pricePerUnit: item.price_per_unit === null ? '' : String(item.price_per_unit),
              priceUnit: item.price_unit || '',
              actualWeight:
                item.actual_weight === null || item.actual_weight === undefined
                  ? ''
                  : String(item.actual_weight),
              actualWeightUnit: item.actual_weight_unit || '',
            };
            const baseWeights = resolveItemWeights(item);
            const rawActual = price.actualWeight.trim();
            const validEditedActual =
              rawActual && isValidPositiveDecimal(rawActual, 3, 1_000_000) && price.actualWeightUnit;
            const editedActualKg =
              selectedSubmission.status === 'PENDING_APPROVAL'
                ? validEditedActual
                  ? computeActualWeightKg(rawActual, price.actualWeightUnit)
                  : null
                : baseWeights.actualWeightKg;
            const effectiveKg = editedActualKg ?? baseWeights.estimatedWeightKg;
            const isUsingEstimatedFallback =
              selectedSubmission.status === 'PENDING_APPROVAL'
                ? !rawActual
                : baseWeights.actualWeightKg === null;
            const isPendingApproval = selectedSubmission.status === 'PENDING_APPROVAL';
            const liveLineTotalPrice = isPendingApproval
              ? computeStockLineTotalPrice({
                  enteredQuantity: quantity,
                  enteredUnit: item.entered_unit,
                  effectiveWeightKg: effectiveKg,
                  pricePerUnit: price.pricePerUnit,
                  priceUnit: price.priceUnit,
                })
              : undefined;

            return (
              <CommodityLineDetailCard
                key={item.id}
                item={{
                  id: item.id,
                  commodityName,
                  enteredQuantity: quantity,
                  enteredUnit: item.entered_unit,
                  bagWeightKg: item.bag_weight_kg,
                  estimatedWeightKg: baseWeights.estimatedWeightKg,
                  actualWeight: baseWeights.actualWeight,
                  actualWeightUnit: baseWeights.actualWeightUnit,
                  actualWeightKg: baseWeights.actualWeightKg,
                  effectiveWeightKg: effectiveKg,
                  isEstimatedFallback: isUsingEstimatedFallback,
                  pricePerUnit: item.price_per_unit,
                  priceUnit: item.price_unit,
                  lineTotalPrice: liveLineTotalPrice,
                  ownerDiff: lineOwnerDiff,
                }}
                labels={{
                  quantity: copy.quantity,
                  unit: copy.unit,
                  estimatedWeight: copy.normalizedKg,
                  actualWeight: copy.actualWeight,
                  effectiveWeight: copy.effectiveWeight,
                  pricePerUnit: copy.pricePerUnit,
                  totalPrice: copy.totalPrice,
                  notProvided: copy.notProvided,
                  estimatedFallbackBadge: copy.estimatedFallbackBadge,
                  editedByOwnerTag: copy.editedByOwnerTag,
                  addedByOwnerTag: copy.addedByOwnerTag,
                  originalLabel: copy.originalLabel,
                  modifiedLabel: copy.modifiedLabel,
                }}
                actualWeightEditor={
                  isPendingApproval ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex gap-1.5">
                        <input
                          aria-label={`${copy.actualWeight} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                          type="number"
                          min="0.001"
                          max="1000000"
                          step="0.001"
                          inputMode="decimal"
                          value={price.actualWeight}
                          onChange={(event) =>
                            setConfirmedPrices((current) => ({
                              ...current,
                              [item.id]: { ...price, actualWeight: event.target.value },
                            }))
                          }
                          {...typedNumberInputProps}
                          className="no-number-spinner h-8 min-w-0 flex-1 rounded border border-[#D7DEE7] bg-white px-2 text-xs text-[#202B36] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                        />
                        <FloatingSelect
                          ariaLabel={`${copy.actualWeightUnit} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                          value={price.actualWeightUnit}
                          placeholder={copy.selectActualWeightUnit}
                          onChange={(value) =>
                            setConfirmedPrices((current) => ({
                              ...current,
                              [item.id]: {
                                ...price,
                                actualWeightUnit: value as StockActualWeightUnit | '',
                              },
                            }))
                          }
                          options={[
                            { value: 'METRIC_TONNE', label: 'Tonne' },
                            { value: 'QUINTAL', label: 'Quintal' },
                            { value: 'KG', label: 'KG' },
                          ]}
                          triggerClassName="h-8 min-w-28 rounded text-[10px] dark:bg-[#181B20]"
                        />
                      </div>
                      {rawActual ? (
                        validEditedActual && editedActualKg !== null ? (
                          <span className="text-[10px] font-semibold text-[#15548A] dark:text-[#D1D5DB]">
                            {formatStockTonnes(editedActualKg)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-red-700 dark:text-red-300">
                            {copy.actualWeightError}
                          </span>
                        )
                      ) : (
                        <span className="text-[10px] text-[#64748B] dark:text-[#9CA3AF]">
                          {copy.notProvided}
                        </span>
                      )}
                    </div>
                  ) : undefined
                }
                priceEditor={
                  isPendingApproval ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex gap-1.5">
                        <input
                          aria-label={`${copy.pricePerUnit} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                          type="number"
                          min="0.0001"
                          step="0.0001"
                          inputMode="decimal"
                          value={price.pricePerUnit}
                          onChange={(event) =>
                            setConfirmedPrices((current) => ({
                              ...current,
                              [item.id]: { ...price, pricePerUnit: event.target.value },
                            }))
                          }
                          {...typedNumberInputProps}
                          className="no-number-spinner h-8 min-w-0 flex-1 rounded border border-[#D7DEE7] bg-white px-2 text-xs text-[#202B36] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                        />
                        <FloatingSelect
                          ariaLabel={`${copy.priceUnit} ${commodities.find((commodity) => commodity.id === item.commodity_id)?.name || ''}`}
                          value={price.priceUnit}
                          placeholder={copy.selectPriceUnit}
                          onChange={(value) =>
                            setConfirmedPrices((current) => ({
                              ...current,
                              [item.id]: { ...price, priceUnit: value as StockPriceUnit | '' },
                            }))
                          }
                          options={[
                            { value: 'KG', label: 'KG' },
                            { value: 'QUINTAL', label: 'QUINTAL' },
                            { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
                            { value: 'BAG', label: 'BAG' },
                          ]}
                          triggerClassName="h-8 min-w-28 rounded text-[10px] dark:bg-[#181B20]"
                        />
                      </div>
                      {price.pricePerUnit.trim() ? (
                        <span className="text-[10px] font-semibold text-[#15548A] dark:text-[#D1D5DB]">
                          ₹{price.pricePerUnit} / {price.priceUnit || copy.selectPriceUnit}
                        </span>
                      ) : (
                        <span className="text-[10px] text-[#64748B] dark:text-[#9CA3AF]">
                          {copy.notProvided}
                        </span>
                      )}
                      {price.pricePerUnit.trim() &&
                      (!/^\d+(?:\.\d{1,4})?$/.test(price.pricePerUnit.trim()) ||
                        Number(price.pricePerUnit) <= 0 ||
                        !price.priceUnit) ? (
                        <span className="text-[10px] text-red-700 dark:text-red-300">
                          {copy.priceError}
                        </span>
                      ) : null}
                    </div>
                  ) : undefined
                }
              />
            );
          })}
        </div>
        {diffSummary && diffSummary.removedLines.length > 0 && (
          <SubmissionRemovedLinesNotice
            removedLines={diffSummary.removedLines}
            resolveCommodityName={resolveCommodityName}
            removedLabel={copy.removedByOwnerLines}
          />
        )}
      </div>

      <div className="space-y-3 p-4">
        {actionError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{actionError}</p>}
        {selectedSubmission.status === 'PENDING_APPROVAL' && (
          isSupportView ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
              Read-only support mode: approval, edit, and rejection actions are disabled.
            </p>
          ) : (
          <>
            <label className="block text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              {copy.ownerRemarkOptionalLabel}
              <textarea
                rows={2}
                maxLength={2000}
                value={approvalRemark}
                onChange={(event) => setApprovalRemark(event.target.value)}
                placeholder={copy.ownerRemarkPlaceholder}
                className="mt-1.5 w-full resize-y rounded-md border border-[#D7DEE7] bg-white px-3 py-2 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(action)} onClick={() => void performAction('approve')} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
                {action === 'approve' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}{copy.approve}
              </button>
              <button type="button" disabled={Boolean(action)} onClick={() => { setIsEditModalOpen(true); setActionError(null); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#15548A]/40 bg-[#15548A]/5 px-3 text-xs font-bold text-[#15548A] hover:bg-[#15548A]/10 disabled:opacity-50 dark:border-[#383F4B] dark:bg-[#232730] dark:text-[#ECEEF2] dark:hover:bg-[#2C313A]">
                <Pencil className="h-3.5 w-3.5" />{copy.editAndVerifyButton}
              </button>
              <button type="button" disabled={Boolean(action)} onClick={() => { setRejecting((current) => !current); setActionError(null); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-red-200 px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/30">
                <X className="h-3.5 w-3.5" />{copy.reject}
              </button>
            </div>
            {rejecting && (
              <form onSubmit={(event) => { event.preventDefault(); void performAction('reject'); }} className="space-y-2">
                <label className="block text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {copy.rejectionReason}
                  <textarea required value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} rows={2} className="mt-1.5 w-full resize-y rounded-md border border-[#D7DEE7] bg-white px-3 py-2 text-sm text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" />
                </label>
                <button type="submit" disabled={Boolean(action) || !rejectionReason.trim()} className="min-h-9 rounded-md bg-red-700 px-3 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50">
                  {action === 'reject' ? <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> : null}{copy.confirmReject}
                </button>
              </form>
            )}
          </>
          )
        )}
      </div>

      <div className="p-4">
        <h3 className="mb-2 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">{copy.reviewHistory}</h3>
        {!reviewHistory?.reviews.length ? (
          <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{copy.noReviews}</p>
        ) : (
          <SubmissionReviewTimeline
            reviews={reviewHistory.reviews}
            eventLabels={copy.reviewEventLabels}
            resolveWarehouseName={resolveWarehouseName}
            resolveCommodityName={resolveCommodityName}
            priceChangesLabel={copy.priceChanges}
            actualWeightChangesLabel={copy.actualWeightChanges}
            remarkLabel={copy.ownerRemarkLabel}
            notProvidedLabel={copy.notProvided}
            fieldLabels={{
              warehouse: copy.warehouse,
              movementType: copy.transactionTypeLabel,
              referenceNumber: copy.referenceNumber,
              vehicleNumber: copy.vehicleNumber,
              supplierName: copy.supplierName,
              supplierCity: copy.supplierCity,
              customerName: copy.customerName,
              customerCity: copy.customerCity,
              notes: copy.notes,
              commodityLine: copy.commodityLines,
            }}
            getApprovedPriceChanges={getApprovedPriceChanges}
            getApprovedActualWeightChanges={getApprovedActualWeightChanges}
          />
        )}
      </div>
    </div>
  );

  const warehouseOptions = useMemo<FloatingComboboxOption[]>(
    () => [
      { value: 'ALL', label: copy.allWarehouses },
      ...warehouses.map((warehouse) => ({
        value: warehouse.id,
        label: warehouse.name,
        keywords: warehouse.warehouseCode,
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

  const headerIcon = useMemo(
    () => <ClipboardCheck className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerRoleBadge = useMemo(
    () =>
      business?.role ? (
        <span className="rounded-md border border-[#D7DEE7] px-2.5 py-1 text-xs font-bold text-[#475569] dark:border-[#2A2F38] dark:text-[#D1D5DB]">
          {business.role}
        </span>
      ) : null,
    [business?.role]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={copy.title}
          subtitle={copy.description}
          actions={headerRoleBadge}
        />

        {pageLoading ? (
          <SubmissionsMasterDetailSkeleton variant="approvals" />
        ) : pageError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">{pageError}</div>
        ) : (
          <>
            <StockApprovalsToolbar
              pendingCount={total}
              warehouseFilter={warehouseFilter}
              onWarehouseFilterChange={setWarehouseFilter}
              warehouseOptions={warehouseOptions}
              transactionTypeFilter={transactionTypeFilter}
              onTransactionTypeFilterChange={setTransactionTypeFilter}
              typeOptions={typeOptions}
              pendingTitleLabel={copy.pendingTab}
              warehouseFilterLabel={copy.warehouseFilter}
              transactionTypeFilterLabel={copy.transactionTypeFilter}
            />

            {listError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{listError}</p>}

            <SuccessDialog
              isOpen={Boolean(actionSuccess)}
              title={actionSuccess?.title || copy.title}
              tone={actionSuccess?.tone || 'success'}
              message={actionSuccess?.message || null}
              summary={
                actionSuccess?.summary ? (
                  <StockActionSummaryCard data={actionSuccess.summary} />
                ) : null
              }
              onClose={() => setActionSuccess(null)}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:items-start">
              <section className="min-w-0 flex flex-col max-h-[65dvh] lg:max-h-[calc(100dvh-16rem)] rounded-lg border border-[#E5E9EF] bg-white dark:border-[#2A2F38] dark:bg-[#181B20] overflow-hidden">
                <div className="flex shrink-0 items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.pendingTab}</h2>
                  <span className="text-xs tabular-nums text-[#64748B] dark:text-[#9CA3AF]">{total}</span>
                </div>
                <div ref={listContainerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {listLoading && submissions.length > 0 && (
                    <div className="h-0.5 w-full dhaanya-shimmer" aria-hidden="true" />
                  )}
                  {(listLoading || !submissionsLoaded) && submissions.length === 0 ? (
                    <SubmissionListRowsSkeleton count={4} />
                  ) : (
                    <div
                      key={`${warehouseFilter}:${transactionTypeFilter}`}
                      className="dhaanya-page-enter"
                    >
                      {submissions.length === 0 ? (
                        <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.emptyQueue}</p>
                      ) : (
                        <ul
                          className={`divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] transition-opacity duration-150 ${
                            listLoading ? 'opacity-60' : 'opacity-100'
                          }`}
                        >
                      {submissions.map((submission) => (
                        <li key={submission.id}>
                          <button
                            type="button"
                            onClick={() => void loadDetail(submission.id)}
                            aria-current={selectedId === submission.id ? 'true' : undefined}
                            className={`w-full px-4 py-3 text-left transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] ${selectedId === submission.id ? 'bg-sky-50 dark:bg-[#232730]' : ''}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClasses(submission.status)}`}>{copy.statusLabels[submission.status]}</span>
                                <span className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]">{submission.transaction_type === 'INWARD' ? copy.inward : copy.outward}</span>
                              </div>
                              <time className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">{submission.submitted_at.slice(0, 10)}</time>
                            </div>
                            <div className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-xs sm:grid-cols-2">
                              <span className="truncate text-[#334155] dark:text-[#D1D5DB]">{copy.employee}: {employeeNames.get(submission.submitted_by) || submission.submitted_by.slice(0, 8)}</span>
                              <span className="truncate text-[#334155] dark:text-[#D1D5DB]">{copy.warehouse}: {warehouseNames.get(submission.warehouse_id) || submission.warehouse_id.slice(0, 8)}</span>
                              <span className="text-[#64748B] dark:text-[#9CA3AF]">{copy.date}: {submission.transaction_date}</span>
                              {submission.reference_number && <span className="truncate text-[#64748B] dark:text-[#9CA3AF]">{submission.reference_number}</span>}
                            </div>
                          </button>
                        </li>
                      ))}
                        </ul>
                      )}
                    </div>
                  )}
                  {hasMore && (
                    <div ref={autoLoadSentinelRef} className="border-t border-[#E5E9EF] dark:border-[#2A2F38]">
                      {listLoading ? (
                        <SubmissionListRowsSkeleton count={2} />
                      ) : (
                        <div className="p-3 text-center">
                          <button type="button" onClick={() => void loadSubmissions(pageOffset, true)} className="min-h-9 rounded-md px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F1F5F9] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]">
                            {copy.loadMore}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 rounded-lg border border-[#E5E9EF] bg-white dark:border-[#2A2F38] dark:bg-[#181B20] overflow-hidden">
                <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.detailsTitle}</h2>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {submissionDetailContent}
                </div>
              </section>
            </div>

            <FloatingDetailModal
              isOpen={Boolean(selectedId)}
              title={copy.detailsTitle}
              closeLabel={t.workspace.closeDialog}
              onClose={handleCloseDetail}
            >
              {submissionDetailContent}
            </FloatingDetailModal>

            <OwnerEditSubmissionModal
              isOpen={isEditModalOpen && !isSupportView && Boolean(detail)}
              submission={detail?.submission || null}
              items={detail?.items || []}
              employeeName={
                detail?.submission
                  ? employeeNames.get(detail.submission.submitted_by) ||
                    detail.submission.submitted_by
                  : ''
              }
              warehouses={warehouses}
              onClose={() => setIsEditModalOpen(false)}
              onSaved={async (result) => {
                setIsEditModalOpen(false);
                setApprovalRemark('');
                const commodityNameMap = new Map(commodities.map((c) => [c.id, c.name]));
                setActionSuccess({
                  title: copy.actionAlertTitles.OWNER_EDITED,
                  message: copy.ownerEditVerifiedSuccess,
                  tone: 'success',
                  summary: buildStockSummaryFromSubmission({
                    actionLabel: copy.reviewEventLabels.OWNER_EDITED,
                    actionBadgeTone: 'emerald',
                    submission: result.submission,
                    items: Array.isArray(result.items) && result.items.length > 0 ? result.items : detail?.items || [],
                    warehouseName:
                      warehouseNames.get(result.submission.warehouse_id) ||
                      result.submission.warehouse_id.slice(0, 8),
                    commodityNames: commodityNameMap,
                    actorName:
                      employeeNames.get(result.submission.submitted_by) ||
                      result.submission.submitted_by.slice(0, 8),
                    documentNumber: result.transaction?.document_number || null,
                    noteOrReasonLabel: result.submission.owner_remark
                      ? copy.ownerRemarkLabel
                      : copy.notes,
                    noteOrReasonText: result.submission.owner_remark || result.submission.notes,
                    noteOrReasonTone: result.submission.owner_remark ? 'amber' : 'neutral',
                    partyLabels: {
                      supplierLabel: copy.supplierName,
                      customerLabel: copy.customerName,
                    },
                  }),
                });
                await refreshAfterAction();
              }}
            />
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
