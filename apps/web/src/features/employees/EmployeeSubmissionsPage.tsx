import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Loader2,
  Pencil,
  RefreshCw,
  ScrollText,
  Trash2,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingCombobox, FloatingComboboxOption } from '../../components/FloatingCombobox';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  buildStockSummaryFromSubmission,
  StockActionSummaryCard,
  StockActionSummaryData,
} from '../stock/StockActionSummaryCard';
import { CommodityLinesDetailList } from '../stock/CommodityLinesDetailList';
import { EditedByOwnerTag, OwnerFieldDiff, OwnerRemarkBox } from '../stock/OwnerEditBadge';
import {
  buildCommodityLineOwnerDiff,
  SubmissionRemovedLinesNotice,
  SubmissionReviewTimeline,
} from '../stock/SubmissionAuditPanels';
import { computeOwnerEditDiffSummary } from '../stock/ownerEditDiff';
import { WithdrawSubmissionSummary } from './WithdrawSubmissionSummary';
import { useAutoLoadMore } from '../../hooks/useAutoLoadMore';
import {
  SubmissionDetailSkeleton,
  SubmissionListRowsSkeleton,
  SubmissionsMasterDetailSkeleton,
} from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import {
  BusinessCommodity,
  getCommodities,
  getMyStockSubmissions,
  getStockSubmission,
  getStockSubmissionReviews,
  getWarehouses,
  peekCachedCommodities,
  peekCachedMyStockSubmissions,
  peekCachedWarehouses,
  StockSubmissionDetail,
  StockSubmissionReviewHistory,
  StockSubmissionStatusFilter,
  StockTransactionSubmission,
  Warehouse,
  withdrawStockTransactionSubmission,
} from '../../lib/api';
import {
  computeSubmissionItemKg,
  formatStockTonnes,
  getSubmissionStatusClasses,
  useEmployeeAccess,
} from './useEmployeeWorkspace';
import { getApprovedActualWeightChanges, resolveItemWeights } from '../stock/stock-weights';

type TransactionTypeFilter = 'ALL' | 'INWARD' | 'OUTWARD';

const PAGE_SIZE = 25;

interface EmployeeSubmissionsFilterBarProps {
  warehouseFilter: string;
  onWarehouseFilterChange: (nextValue: string) => void;
  warehouseOptions: FloatingComboboxOption[];
  typeFilter: TransactionTypeFilter;
  onTypeFilterChange: (nextValue: TransactionTypeFilter) => void;
  typeOptions: FloatingSelectOption[];
  statusFilter: StockSubmissionStatusFilter;
  onStatusFilterChange: (nextValue: StockSubmissionStatusFilter) => void;
  statusOptions: FloatingSelectOption[];
  warehouseLabel: string;
  transactionTypeLabel: string;
  statusFilterLabel: string;
  total: number;
  submissionCountLabel: string;
}

const EmployeeSubmissionsFilterBar = React.memo<EmployeeSubmissionsFilterBarProps>(
  ({
    warehouseFilter,
    onWarehouseFilterChange,
    warehouseOptions,
    typeFilter,
    onTypeFilterChange,
    typeOptions,
    statusFilter,
    onStatusFilterChange,
    statusOptions,
    warehouseLabel,
    transactionTypeLabel,
    statusFilterLabel,
    total,
    submissionCountLabel,
  }) => (
    <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E5E9EF] dark:border-[#2A2F38] pb-4">
      <FloatingCombobox
        ariaLabel={warehouseLabel}
        value={warehouseFilter}
        allValue="ALL"
        onSelectOption={onWarehouseFilterChange}
        options={warehouseOptions}
        className="min-w-48"
        triggerClassName="h-9 rounded-lg"
        inputClassName="text-xs"
      />

      <FloatingSelect
        ariaLabel={transactionTypeLabel}
        value={typeFilter}
        onChange={(nextValue) => onTypeFilterChange(nextValue as TransactionTypeFilter)}
        options={typeOptions}
        className="min-w-36"
        triggerClassName="h-9 rounded-lg text-xs"
      />

      <FloatingSelect
        ariaLabel={statusFilterLabel}
        value={statusFilter}
        onChange={(nextValue) => onStatusFilterChange(nextValue as StockSubmissionStatusFilter)}
        options={statusOptions}
        className="min-w-40"
        triggerClassName="h-9 rounded-lg text-xs"
      />

      <span className="ml-auto text-xs font-semibold tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
        {total} {submissionCountLabel}
      </span>
    </div>
  )
);

export const EmployeeSubmissionsPage: React.FC = () => {
  const { t } = useTranslation();
  const portal = t.employeePortal;
  const copy = t.employeeWarehouse;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { business, isAccessLoading, accessError, retryAccess } = useEmployeeAccess();

  const cachedWh = peekCachedWarehouses();
  const cachedComm = peekCachedCommodities();
  const cachedInitialSubmissions = peekCachedMyStockSubmissions({
    status: 'ALL',
    limit: PAGE_SIZE,
    offset: 0,
  });

  const [warehouses, setWarehouses] = useState<Warehouse[]>(
    (cachedWh?.warehouses || []).filter((w) => (w.status || '').toUpperCase() === 'ACTIVE')
  );
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(
    cachedComm?.commodities || []
  );
  const [metaError, setMetaError] = useState<string | null>(null);

  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<TransactionTypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StockSubmissionStatusFilter>('ALL');

  const [submissions, setSubmissions] = useState<StockTransactionSubmission[]>(
    cachedInitialSubmissions?.submissions || []
  );
  const [total, setTotal] = useState(cachedInitialSubmissions?.pagination.total || 0);
  const [offset, setOffset] = useState(cachedInitialSubmissions?.submissions.length || 0);
  const [submissionsLoaded, setSubmissionsLoaded] = useState(Boolean(cachedInitialSubmissions));
  const [listLoading, setListLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const deepLinkedIdRef = useRef<string | null>(null);
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [detail, setDetail] = useState<StockSubmissionDetail | null>(null);
  const [reviewHistory, setReviewHistory] = useState<StockSubmissionReviewHistory | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [withdrawing, setWithdrawing] = useState(false);
  const [pendingWithdraw, setPendingWithdraw] = useState<StockTransactionSubmission | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<{
    message: string;
    summary: StockActionSummaryData;
  } | null>(null);

  const loadMetadata = useCallback(async (silent = false) => {
    if (!silent) {
      setMetaError(null);
    }
    try {
      const [whRes, commRes] = await Promise.all([getWarehouses(), getCommodities()]);
      setWarehouses(
        (whRes.warehouses || []).filter((w) => (w.status || '').toUpperCase() === 'ACTIVE')
      );
      setCommodities(commRes.commodities || []);
      setMetaError(null);
    } catch (err) {
      if (!silent) {
        setMetaError(err instanceof Error ? err.message : copy.historyLoadError);
      }
    }
  }, [copy.historyLoadError]);

  useEffect(() => {
    if (!business) return;
    void loadMetadata();
  }, [business, loadMetadata]);

  const loadSubmissions = useCallback(
    async (nextOffset: number, append: boolean, forceRefresh = false, silent = false) => {
      const queryFilters = {
        status: statusFilter,
        warehouseId: warehouseFilter === 'ALL' ? undefined : warehouseFilter,
        transactionType: typeFilter === 'ALL' ? undefined : typeFilter,
        limit: PAGE_SIZE,
        offset: nextOffset,
      };
      if (!silent && (append || forceRefresh || !peekCachedMyStockSubmissions(queryFilters))) {
        setListLoading(true);
      }
      if (!silent) {
        setListError(null);
      }
      try {
        const page = await getMyStockSubmissions(queryFilters, { forceRefresh });
        setSubmissions((current) =>
          append ? [...current, ...page.submissions] : page.submissions
        );
        setTotal(page.pagination.total);
        setOffset(nextOffset + page.submissions.length);
        setListError(null);

        if (
          !append &&
          selectedIdRef.current &&
          selectedIdRef.current !== deepLinkedIdRef.current &&
          !page.submissions.some((submission) => submission.id === selectedIdRef.current)
        ) {
          setSelectedId(null);
          setDetail(null);
          setReviewHistory(null);
        }
      } catch (err) {
        if (!silent) {
          setListError(err instanceof Error ? err.message : copy.historyLoadError);
        }
      } finally {
        if (!silent) {
          setListLoading(false);
        }
        setSubmissionsLoaded(true);
      }
    },
    [copy.historyLoadError, statusFilter, typeFilter, warehouseFilter]
  );

  useEffect(() => {
    if (!business) return;
    void loadSubmissions(0, false);
  }, [business, loadSubmissions]);

  useQueryTagSync(
    ['stock:submissions'],
    () => loadSubmissions(0, false, false, true),
    { enabled: Boolean(business), pollIntervalMs: 20_000 }
  );

  useQueryTagSync(
    ['warehouses', 'commodities'],
    () => loadMetadata(true),
    { enabled: Boolean(business) }
  );

  const warehouseMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, w])),
    [warehouses]
  );
  const commodityMap = useMemo(
    () => new Map(commodities.map((c) => [c.id, c])),
    [commodities]
  );
  const commodityNameMap = useMemo(
    () => new Map(commodities.map((c) => [c.id, c.name])),
    [commodities]
  );

  const loadDetail = useCallback(
    async (submissionId: string) => {
      setSelectedId(submissionId);
      setDetailLoading(true);
      setDetailError(null);
      setActionError(null);
      setActionSuccess(null);
      try {
        const [submissionDetail, history] = await Promise.all([
          getStockSubmission(submissionId),
          getStockSubmissionReviews(submissionId),
        ]);
        setDetail(submissionDetail);
        setReviewHistory(history);
      } catch (err) {
        setDetail(null);
        setReviewHistory(null);
        setDetailError(err instanceof Error ? err.message : copy.historyLoadError);
      } finally {
        setDetailLoading(false);
      }
    },
    [copy.historyLoadError]
  );

  useEffect(() => {
    if (!business) return;
    const requestedSubmissionId = searchParams.get('submissionId');
    if (!requestedSubmissionId) return;

    deepLinkedIdRef.current = requestedSubmissionId;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('submissionId');
    setSearchParams(nextParams, { replace: true });
    void loadDetail(requestedSubmissionId);
  }, [business, loadDetail, searchParams, setSearchParams]);

  const handleConfirmWithdraw = async () => {
    if (!pendingWithdraw) return;
    const targetSubmission = pendingWithdraw;
    setWithdrawing(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await withdrawStockTransactionSubmission(targetSubmission.id);
      const resolvedItems =
        detail?.submission.id === targetSubmission.id
          ? detail.items
          : targetSubmission.items || [];
      const summary = buildStockSummaryFromSubmission({
        actionLabel: t.stockApprovals.reviewEventLabels.WITHDRAWN,
        actionBadgeTone: 'amber',
        submission: targetSubmission,
        items: resolvedItems,
        warehouseName:
          warehouseMap.get(targetSubmission.warehouse_id)?.name ||
          targetSubmission.warehouse_id.slice(0, 8),
        commodityNames: new Map(
          Array.from(commodityMap.entries()).map(([id, c]) => [id, c.name])
        ),
        noteOrReasonLabel: t.stockApprovals.notes,
        noteOrReasonText: targetSubmission.notes,
        partyLabels: {
          supplierLabel: t.stockApprovals.supplierName,
          customerLabel: t.stockApprovals.customerName,
        },
      });
      setActionSuccess({ message: copy.withdrawSuccess, summary });
      await loadSubmissions(0, false);
      await loadDetail(targetSubmission.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : copy.submitError);
    } finally {
      setWithdrawing(false);
      setPendingWithdraw(null);
    }
  };

  const selectedSubmission =
    detail?.submission || submissions.find((s) => s.id === selectedId) || null;
  const diffSummary = useMemo(
    () => computeOwnerEditDiffSummary(reviewHistory?.reviews, selectedSubmission, detail?.items),
    [detail?.items, reviewHistory?.reviews, selectedSubmission]
  );
  const resolveWarehouseName = useCallback(
    (whId: string) => warehouseMap.get(whId)?.name || whId.slice(0, 8),
    [warehouseMap]
  );
  const resolveCommodityName = useCallback(
    (commId: string) => commodityMap.get(commId)?.name || commId.slice(0, 8),
    [commodityMap]
  );
  const hasMore = offset < total;
  const isInitialLoading = isAccessLoading;
  const combinedError = accessError || metaError;

  const autoLoadSentinelRef = useAutoLoadMore({
    enabled: hasMore && !isInitialLoading,
    isLoading: listLoading,
    onLoadMore: () => void loadSubmissions(offset, true),
    rootRef: listContainerRef,
  });

  const selectedDetailTotalKg = useMemo(() => {
    if (!detail?.items) return 0;
    return detail.items.reduce((sum, item) => sum + computeSubmissionItemKg(item), 0);
  }, [detail?.items]);

  const handleCloseDetail = useCallback(() => {
    deepLinkedIdRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setReviewHistory(null);
    setDetailError(null);
  }, []);

  const submissionDetailContent = detailLoading ? (
    <SubmissionDetailSkeleton />
  ) : detailError ? (
    <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">
      {detailError}
    </p>
  ) : !detail || !selectedSubmission ? (
    (listLoading || !submissionsLoaded) && submissions.length === 0 ? (
      <SubmissionDetailSkeleton />
    ) : (
      <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">
        {portal.selectSubmissionPrompt}
      </p>
    )
  ) : (
    <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${getSubmissionStatusClasses(
              selectedSubmission.status
            )}`}
          >
            {copy.statusLabels[selectedSubmission.status]}
          </span>
          {(selectedSubmission.edited_by_owner || diffSummary?.hasOwnerEdits) && (
            <EditedByOwnerTag label={t.stockApprovals.editedByOwnerTag} />
          )}
          <span className="text-xs font-bold text-[#334155] dark:text-[#D1D5DB]">
            {selectedSubmission.transaction_type === 'INWARD'
              ? copy.inwardOption
              : copy.outwardOption}
          </span>
          <span className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
            {selectedSubmission.transaction_date}
          </span>
        </div>

        {diffSummary?.fields.transactionType.changed && (
          <OwnerFieldDiff
            editedLabel={t.stockApprovals.editedByOwnerTag}
            originalLabel={t.stockApprovals.originalLabel}
            modifiedLabel={t.stockApprovals.modifiedLabel}
            before={
              diffSummary.fields.transactionType.before === 'INWARD'
                ? copy.inwardOption
                : copy.outwardOption
            }
            after={
              diffSummary.fields.transactionType.after === 'INWARD'
                ? copy.inwardOption
                : copy.outwardOption
            }
            notProvidedLabel={t.stockApprovals.notProvided}
          />
        )}

        <dl className="grid grid-cols-1 gap-x-3 gap-y-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">
              {portal.warehouseLabel}
            </dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {warehouseMap.get(selectedSubmission.warehouse_id)?.name ||
                selectedSubmission.warehouse_id}
              {diffSummary?.fields.warehouse.changed && (
                <OwnerFieldDiff
                  editedLabel={t.stockApprovals.editedByOwnerTag}
                  originalLabel={t.stockApprovals.originalLabel}
                  modifiedLabel={t.stockApprovals.modifiedLabel}
                  before={
                    diffSummary.fields.warehouse.before
                      ? resolveWarehouseName(diffSummary.fields.warehouse.before)
                      : null
                  }
                  after={
                    diffSummary.fields.warehouse.after
                      ? resolveWarehouseName(diffSummary.fields.warehouse.after)
                      : null
                  }
                  notProvidedLabel={t.stockApprovals.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">
              {t.stockApprovals.referenceNumber}
            </dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedSubmission.reference_number || t.stockApprovals.notProvided}
              {diffSummary?.fields.referenceNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={t.stockApprovals.editedByOwnerTag}
                  originalLabel={t.stockApprovals.originalLabel}
                  modifiedLabel={t.stockApprovals.modifiedLabel}
                  before={diffSummary.fields.referenceNumber.before}
                  after={diffSummary.fields.referenceNumber.after}
                  notProvidedLabel={t.stockApprovals.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.stockApprovals.vehicleNumber}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedSubmission.vehicle_number || t.stockApprovals.notProvided}
              {diffSummary?.fields.vehicleNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={t.stockApprovals.editedByOwnerTag}
                  originalLabel={t.stockApprovals.originalLabel}
                  modifiedLabel={t.stockApprovals.modifiedLabel}
                  before={diffSummary.fields.vehicleNumber.before}
                  after={diffSummary.fields.vehicleNumber.after}
                  notProvidedLabel={t.stockApprovals.notProvided}
                />
              )}
            </dd>
          </div>
          {selectedSubmission.transaction_type === 'INWARD' ? (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.stockApprovals.supplierName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.sender_name || t.stockApprovals.notProvided}
                  {diffSummary?.fields.senderName.changed && (
                    <OwnerFieldDiff
                      editedLabel={t.stockApprovals.editedByOwnerTag}
                      originalLabel={t.stockApprovals.originalLabel}
                      modifiedLabel={t.stockApprovals.modifiedLabel}
                      before={diffSummary.fields.senderName.before}
                      after={diffSummary.fields.senderName.after}
                      notProvidedLabel={t.stockApprovals.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.stockApprovals.supplierCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.sender_city || t.stockApprovals.notProvided}
                  {diffSummary?.fields.senderCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={t.stockApprovals.editedByOwnerTag}
                      originalLabel={t.stockApprovals.originalLabel}
                      modifiedLabel={t.stockApprovals.modifiedLabel}
                      before={diffSummary.fields.senderCity.before}
                      after={diffSummary.fields.senderCity.after}
                      notProvidedLabel={t.stockApprovals.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.stockApprovals.customerName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.receiver_name || t.stockApprovals.notProvided}
                  {diffSummary?.fields.receiverName.changed && (
                    <OwnerFieldDiff
                      editedLabel={t.stockApprovals.editedByOwnerTag}
                      originalLabel={t.stockApprovals.originalLabel}
                      modifiedLabel={t.stockApprovals.modifiedLabel}
                      before={diffSummary.fields.receiverName.before}
                      after={diffSummary.fields.receiverName.after}
                      notProvidedLabel={t.stockApprovals.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.stockApprovals.customerCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedSubmission.receiver_city || t.stockApprovals.notProvided}
                  {diffSummary?.fields.receiverCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={t.stockApprovals.editedByOwnerTag}
                      originalLabel={t.stockApprovals.originalLabel}
                      modifiedLabel={t.stockApprovals.modifiedLabel}
                      before={diffSummary.fields.receiverCity.before}
                      after={diffSummary.fields.receiverCity.after}
                      notProvidedLabel={t.stockApprovals.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          )}
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">
              {portal.submittedAtLabel}
            </dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {new Date(selectedSubmission.submitted_at).toLocaleString()}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">
              {portal.totalSubmittedKgLabel}
            </dt>
            <dd className="font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
              {formatStockTonnes(selectedDetailTotalKg)}
            </dd>
          </div>
        </dl>

        {(selectedSubmission.notes || diffSummary?.fields.notes.changed) && (
          <div className="space-y-1">
            <p className="whitespace-pre-wrap rounded-lg bg-[#F7F8F7] dark:bg-[#13161B] p-2.5 text-xs text-[#475569] dark:text-[#D1D5DB]">
              <strong>{t.stockApprovals.notes}: </strong>{selectedSubmission.notes || t.stockApprovals.notProvided}
            </p>
            {diffSummary?.fields.notes.changed && (
              <OwnerFieldDiff
                editedLabel={t.stockApprovals.editedByOwnerTag}
                originalLabel={t.stockApprovals.originalLabel}
                modifiedLabel={t.stockApprovals.modifiedLabel}
                before={diffSummary.fields.notes.before}
                after={diffSummary.fields.notes.after}
                notProvidedLabel={t.stockApprovals.notProvided}
              />
            )}
          </div>
        )}

        {(selectedSubmission.owner_remark || diffSummary?.latestRemark) && (
          <OwnerRemarkBox
            title={t.stockApprovals.ownerRemarkLabel}
            remark={(selectedSubmission.owner_remark || diffSummary?.latestRemark)!}
            editedAt={selectedSubmission.last_edited_at || diffSummary?.lastEditedAt}
          />
        )}

        {selectedSubmission.status === 'REJECTED' &&
          selectedSubmission.rejection_reason && (
            <p className="rounded-lg bg-red-50 p-2.5 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200">
              <strong>{copy.rejectionReasonLabel}: </strong>
              {selectedSubmission.rejection_reason}
            </p>
          )}
      </div>

      {/* Commodity Lines */}
      <div className="p-4">
        <h3 className="mb-2.5 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">
          {t.stockApprovals.commodityLines}
        </h3>
        <CommodityLinesDetailList
          items={detail.items.map((item, idx) => {
            const weights = resolveItemWeights(item);
            return {
              id: item.id,
              commodityName: resolveCommodityName(item.commodity_id),
              enteredQuantity: Number(item.entered_quantity),
              enteredUnit: item.entered_unit,
              bagWeightKg: item.bag_weight_kg,
              estimatedWeightKg: weights.estimatedWeightKg,
              actualWeight: weights.actualWeight,
              actualWeightUnit: weights.actualWeightUnit,
              actualWeightKg: weights.actualWeightKg,
              effectiveWeightKg: weights.effectiveWeightKg,
              pricePerUnit: item.price_per_unit,
              priceUnit: item.price_unit,
              ownerDiff: buildCommodityLineOwnerDiff(diffSummary, idx, resolveCommodityName),
            };
          })}
          labels={{
            quantity: t.stockApprovals.quantity,
            unit: t.stockApprovals.unit,
            estimatedWeight: t.stockApprovals.normalizedKg,
            actualWeight: t.stockApprovals.actualWeight,
            effectiveWeight: t.stockApprovals.effectiveWeight,
            pricePerUnit: t.stockApprovals.pricePerUnit,
            totalPrice: t.stockApprovals.totalPrice,
            notProvided: t.stockApprovals.notProvided,
            estimatedFallbackBadge: t.stockApprovals.estimatedFallbackBadge,
            editedByOwnerTag: t.stockApprovals.editedByOwnerTag,
            addedByOwnerTag: t.stockApprovals.addedByOwnerTag,
            originalLabel: t.stockApprovals.originalLabel,
            modifiedLabel: t.stockApprovals.modifiedLabel,
          }}
        />
        {diffSummary && diffSummary.removedLines.length > 0 && (
          <SubmissionRemovedLinesNotice
            removedLines={diffSummary.removedLines}
            resolveCommodityName={resolveCommodityName}
            removedLabel={t.stockApprovals.removedByOwnerLines}
          />
        )}
      </div>

      {/* Actions for Pending Submissions */}
      {selectedSubmission.status === 'PENDING_APPROVAL' && (
        <div className="flex flex-wrap gap-2 p-4">
          <button
            type="button"
            disabled={withdrawing}
            onClick={() =>
              navigate(
                `/employee/stock-movement?warehouseId=${encodeURIComponent(
                  selectedSubmission.warehouse_id
                )}&editSubmissionId=${encodeURIComponent(selectedSubmission.id)}`
              )
            }
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] px-3 text-xs font-bold text-white disabled:opacity-50"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>{portal.editInStockMovement}</span>
          </button>

          <button
            type="button"
            disabled={withdrawing}
            onClick={() => setPendingWithdraw(selectedSubmission)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
          >
            {withdrawing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>{copy.withdrawButton}</span>
          </button>
        </div>
      )}

      {/* Review / Audit History */}
      <div className="p-4">
        <h3 className="mb-2 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">
          {portal.reviewTimelineTitle}
        </h3>
        {!reviewHistory?.reviews.length ? (
          <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
            {portal.noReviewEvents}
          </p>
        ) : (
          <SubmissionReviewTimeline
            reviews={reviewHistory.reviews}
            eventLabels={t.stockApprovals.reviewEventLabels}
            resolveWarehouseName={resolveWarehouseName}
            resolveCommodityName={resolveCommodityName}
            priceChangesLabel={t.stockApprovals.priceChanges}
            actualWeightChangesLabel={t.stockApprovals.actualWeightChanges}
            remarkLabel={t.stockApprovals.ownerRemarkLabel}
            notProvidedLabel={t.stockApprovals.notProvided}
            fieldLabels={{
              warehouse: portal.warehouseLabel,
              movementType: copy.transactionTypeLabel,
              referenceNumber: t.stockApprovals.referenceNumber,
              vehicleNumber: t.stockApprovals.vehicleNumber,
              supplierName: t.stockApprovals.supplierName,
              supplierCity: t.stockApprovals.supplierCity,
              customerName: t.stockApprovals.customerName,
              customerCity: t.stockApprovals.customerCity,
              notes: t.stockApprovals.notes,
              commodityLine: t.stockApprovals.commodityLines,
            }}
            getApprovedActualWeightChanges={getApprovedActualWeightChanges}
          />
        )}
      </div>
    </div>
  );

  const warehouseOptions = useMemo<FloatingComboboxOption[]>(
    () => [
      { value: 'ALL', label: portal.allWarehousesFilter },
      ...warehouses.map((w) => ({
        value: w.id,
        label: `${w.warehouseCode} — ${w.name}`,
        keywords: `${w.warehouseCode} ${w.name}`,
      })),
    ],
    [portal.allWarehousesFilter, warehouses]
  );

  const typeOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'ALL', label: portal.allTypesFilter },
      { value: 'INWARD', label: copy.inwardOption },
      { value: 'OUTWARD', label: copy.outwardOption },
    ],
    [copy.inwardOption, copy.outwardOption, portal.allTypesFilter]
  );

  const statusOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'ALL', label: portal.allStatusesFilter },
      { value: 'PENDING_APPROVAL', label: copy.statusLabels.PENDING_APPROVAL },
      { value: 'APPROVED', label: copy.statusLabels.APPROVED },
      { value: 'REJECTED', label: copy.statusLabels.REJECTED },
      { value: 'WITHDRAWN', label: copy.statusLabels.WITHDRAWN },
    ],
    [
      copy.statusLabels.APPROVED,
      copy.statusLabels.PENDING_APPROVAL,
      copy.statusLabels.REJECTED,
      copy.statusLabels.WITHDRAWN,
      portal.allStatusesFilter,
    ]
  );

  const headerIcon = useMemo(
    () => <ScrollText className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadSubmissions(0, false, true);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadSubmissions]);

  const handleRetry = useCallback(async () => {
    setIsRetrying(true);
    try {
      if (accessError) await retryAccess();
      else await loadMetadata();
    } finally {
      setIsRetrying(false);
    }
  }, [accessError, loadMetadata, retryAccess]);

  const headerActions = useMemo(
    () =>
      !combinedError ? (
        <button
          type="button"
          disabled={isRefreshing || listLoading || isInitialLoading}
          onClick={() => void handleRefresh()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2] hover:border-[#15548A] dark:hover:border-[#525B6B] transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || listLoading ? 'animate-spin' : ''}`} />
          <span>
            {isRefreshing || listLoading ? t.workspace.refreshingButton : copy.refreshHistory}
          </span>
        </button>
      ) : null,
    [
      combinedError,
      copy.refreshHistory,
      handleRefresh,
      isInitialLoading,
      isRefreshing,
      listLoading,
      t.workspace.refreshingButton,
    ]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={portal.mySubmissionsTitle}
          subtitle={portal.mySubmissionsSubtitle}
          actions={headerActions}
        />

        {isInitialLoading ? (
          <SubmissionsMasterDetailSkeleton />
        ) : combinedError ? (
          <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-8 shadow-xs space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-red-800 dark:text-red-200">
                  {copy.historyLoadError}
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
          <>

            <EmployeeSubmissionsFilterBar
              warehouseFilter={warehouseFilter}
              onWarehouseFilterChange={setWarehouseFilter}
              warehouseOptions={warehouseOptions}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              typeOptions={typeOptions}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              statusOptions={statusOptions}
              warehouseLabel={portal.warehouseLabel}
              transactionTypeLabel={copy.transactionTypeLabel}
              statusFilterLabel={t.stockApprovals.statusFilter}
              total={total}
              submissionCountLabel={portal.submissionCountLabel}
            />

            {listError && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {listError}
              </p>
            )}
            {actionError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
              >
                {actionError}
              </p>
            )}
            <SuccessDialog
              isOpen={Boolean(actionSuccess)}
              title={t.stockApprovals.actionAlertTitles.WITHDRAWN}
              tone="warning"
              message={actionSuccess?.message || null}
              summary={
                actionSuccess?.summary ? (
                  <StockActionSummaryCard data={actionSuccess.summary} />
                ) : null
              }
              onClose={() => setActionSuccess(null)}
            />

            {/* Master-Detail Submissions Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.95fr)] lg:items-start">
              {/* Left List */}
              <section className="min-w-0 flex flex-col max-h-[65dvh] lg:max-h-[calc(100dvh-16rem)] rounded-2xl border border-[#E5E9EF] bg-white dark:border-[#2A2F38] dark:bg-[#181B20] shadow-xs overflow-hidden">
                <div className="flex shrink-0 items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {portal.mySubmissionsTitle}
                  </h2>
                  <span className="text-xs tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                    {total}
                  </span>
                </div>

                <div ref={listContainerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {listLoading && submissions.length > 0 && (
                    <div className="h-0.5 w-full dhaanya-shimmer" aria-hidden="true" />
                  )}
                  {(listLoading || !submissionsLoaded) && submissions.length === 0 ? (
                    <SubmissionListRowsSkeleton count={4} />
                  ) : (
                    <div
                      key={`${warehouseFilter}:${typeFilter}:${statusFilter}`}
                      className="dhaanya-page-enter"
                    >
                      {submissions.length === 0 ? (
                        <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">
                          {portal.emptySubmissionsFilter}
                        </p>
                      ) : (
                        <ul
                          className={`divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] transition-opacity duration-150 ${
                            listLoading ? 'opacity-60' : 'opacity-100'
                          }`}
                        >
                      {submissions.map((submission) => {
                        const wh = warehouseMap.get(submission.warehouse_id);
                        const items = submission.items || [];
                        const totalKg = items.reduce(
                          (sum, item) => sum + computeSubmissionItemKg(item),
                          0
                        );
                        const previewNames = items
                          .slice(0, 2)
                          .map((item) => commodityMap.get(item.commodity_id)?.name || 'Commodity')
                          .join(', ');
                        const extraItems = items.length > 2 ? ` +${items.length - 2}` : '';

                        return (
                          <li key={submission.id}>
                            <button
                              type="button"
                              onClick={() => void loadDetail(submission.id)}
                              aria-current={selectedId === submission.id ? 'true' : undefined}
                              className={`w-full px-4 py-3.5 text-left transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] ${selectedId === submission.id ? 'bg-sky-50 dark:bg-[#232730]' : ''
                                }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${getSubmissionStatusClasses(
                                      submission.status
                                    )}`}
                                  >
                                    {copy.statusLabels[submission.status]}
                                  </span>
                                  {submission.edited_by_owner && (
                                    <EditedByOwnerTag label={t.stockApprovals.editedByOwnerTag} compact />
                                  )}
                                  <span className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]">
                                    {submission.transaction_type === 'INWARD'
                                      ? copy.inwardOption
                                      : copy.outwardOption}
                                  </span>
                                </div>
                                <time className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                                  {submission.transaction_date}
                                </time>
                              </div>

                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-[#334155] dark:text-[#D1D5DB] truncate">
                                  {wh ? `${wh.warehouseCode} • ${wh.name}` : submission.warehouse_id.slice(0, 8)}
                                </span>
                                {items.length > 0 && (
                                  <span className="font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                                    {formatStockTonnes(totalKg)}
                                  </span>
                                )}
                              </div>

                              {items.length > 0 && (
                                <p className="mt-1 text-xs text-[#64748B] dark:text-[#9CA3AF] truncate">
                                  {previewNames}
                                  {extraItems} ({items.length} {portal.itemsCountLabel})
                                </p>
                              )}

                              {submission.reference_number && (
                                <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF] truncate">
                                  {t.stockApprovals.referenceNumber}: {submission.reference_number}
                                </p>
                              )}
                              {(submission.vehicle_number || submission.transaction_type === 'INWARD' && submission.sender_name || submission.transaction_type === 'OUTWARD' && submission.receiver_name) && (
                                <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF] truncate">
                                  {submission.vehicle_number ? `${t.stockApprovals.vehicleNumber}: ${submission.vehicle_number}` : ''}
                                  {submission.transaction_type === 'INWARD' && submission.sender_name ? ` · ${t.stockApprovals.supplierName}: ${submission.sender_name}` : ''}
                                  {submission.transaction_type === 'OUTWARD' && submission.receiver_name ? ` · ${t.stockApprovals.customerName}: ${submission.receiver_name}` : ''}
                                </p>
                              )}
                            </button>
                          </li>
                        );
                      })}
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
                          <button
                            type="button"
                            onClick={() => void loadSubmissions(offset, true)}
                            className="min-h-9 rounded-md px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F1F5F9] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                          >
                            {copy.loadMore}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              {/* Right Detail Panel (Desktop lg+ only; medium/mobile uses FloatingDetailModal) */}
              <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 rounded-2xl border border-[#E5E9EF] bg-white dark:border-[#2A2F38] dark:bg-[#181B20] shadow-xs overflow-hidden">
                <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {t.stockApprovals.detailsTitle}
                  </h2>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {submissionDetailContent}
                </div>
              </section>
            </div>

            <FloatingDetailModal
              isOpen={Boolean(selectedId)}
              title={t.stockApprovals.detailsTitle}
              closeLabel={t.workspace.closeDialog}
              disableEscape={Boolean(pendingWithdraw)}
              onClose={handleCloseDetail}
            >
              {submissionDetailContent}
            </FloatingDetailModal>
          </>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingWithdraw)}
        title={copy.withdrawConfirm}
        detail={
          pendingWithdraw ? (
            <WithdrawSubmissionSummary
              submission={pendingWithdraw}
              items={
                detail?.submission.id === pendingWithdraw.id
                  ? detail.items
                  : pendingWithdraw.items
              }
              commodityNames={commodityNameMap}
              warehouseName={warehouseMap.get(pendingWithdraw.warehouse_id)?.name}
            />
          ) : undefined
        }
        confirmLabel={copy.withdrawButton}
        cancelLabel={t.warehouses.cancelButton}
        isConfirming={withdrawing}
        onConfirm={() => void handleConfirmWithdraw()}
        onCancel={() => setPendingWithdraw(null)}
      />
    </WorkspaceLayout>
  );
};
