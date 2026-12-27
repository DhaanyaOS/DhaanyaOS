import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingCombobox, FloatingComboboxOption } from '../../components/FloatingCombobox';
import { FloatingDatePicker } from '../../components/FloatingDatePicker';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { FloatingModalPortal } from '../../components/FloatingModalPortal';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  buildStockSummaryFromHistoryEntry,
  buildStockSummaryFromSubmission,
  StockActionSummaryCard,
  StockActionSummaryData,
} from './StockActionSummaryCard';
import {
  ReviewHistoryRowsSkeleton,
  StockHistoryPageSkeleton,
  SubmissionDetailSkeleton,
  SubmissionListRowsSkeleton,
} from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { CommodityLinesDetailList } from './CommodityLinesDetailList';
import { getApprovedActualWeightChanges, resolveItemWeights } from './stock-weights';
import {
  BusinessCommodity,
  BusinessData,
  exportUnifiedStockHistory,
  getCommodities,
  getCurrentBusiness,
  getStockSubmission,
  getStockSubmissionReviews,
  getUnifiedStockHistory,
  getWarehouses,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  peekCachedUnifiedStockHistory,
  peekCachedWarehouses,
  restoreStockSubmission,
  StockSubmissionDetail,
  StockSubmissionReviewHistory,
  StockTransactionReview,
  UnifiedStockActorRole,
  UnifiedStockHistoryActor,
  UnifiedStockHistoryEntry,
  UnifiedStockHistoryFilters,
  UnifiedStockHistoryStatus,
  UnifiedStockHistoryType,
  Warehouse,
} from '../../lib/api';
import { EditedByOwnerTag, OwnerFieldDiff, OwnerRemarkBox } from './OwnerEditBadge';
import { OwnerEditSubmissionModal } from './OwnerEditSubmissionModal';
import {
  buildCommodityLineOwnerDiff,
  SubmissionRemovedLinesNotice,
  SubmissionReviewTimeline,
} from './SubmissionAuditPanels';
import { computeOwnerEditDiffSummary, getOwnerEditEligibility } from './ownerEditDiff';
import { useSupportView } from '../../lib/supportMode';

const PAGE_SIZE = 10;

function replaceTokens(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce(
    (result, [key, value]) => result.replace(`{${key}}`, value),
    template
  );
}

function statusClasses(status: UnifiedStockHistoryStatus): string {
  switch (status) {
    case 'POSTED':
      return 'border-sky-200 bg-sky-50 text-sky-800 dark:border-[#3A404C] dark:bg-[#232730] dark:text-[#E5E7EB]';
    case 'APPROVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
    case 'PENDING_APPROVAL':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
    case 'REJECTED':
      return 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200';
    case 'WITHDRAWN':
      return 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200';
    case 'REVERSED':
      return 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200';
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
    if (
      !item ||
      typeof item !== 'object' ||
      !('price_per_unit' in item) ||
      !('price_unit' in item)
    ) {
      return null;
    }
    const price = item.price_per_unit;
    const unit = item.price_unit;
    if ((typeof price !== 'string' && typeof price !== 'number') || typeof unit !== 'string') {
      return null;
    }
    return `₹${Number(price).toFixed(4)} / ${unit}`;
  };
  const beforeById = new Map(beforeItems.map((item) => [itemKey(item), formatPrice(item)]));

  return afterItems.flatMap((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !('commodity_id' in item) ||
      typeof item.commodity_id !== 'string'
    ) {
      return [];
    }
    const id = itemKey(item);
    if (!id) return [];
    const before = beforeById.get(id) ?? null;
    const after = formatPrice(item);
    if (before === after) return [];
    return [{ commodityId: item.commodity_id, before, after }];
  });
}

export const StockHistoryPage: React.FC = () => {
  const { t } = useTranslation();
  const copy = t.stockHistory;
  const approvalsCopy = t.stockApprovals;
  const historyCopy = t.warehouseHistory;
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedWarehousesRes = peekCachedWarehouses();
  const cachedCommoditiesRes = peekCachedCommodities();
  const cachedInitialHistory = peekCachedUnifiedStockHistory({}, PAGE_SIZE, 0);

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehousesRes?.warehouses || []);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(
    cachedCommoditiesRes?.commodities || []
  );
  const [actors, setActors] = useState<UnifiedStockHistoryActor[]>(
    cachedInitialHistory?.actors || []
  );
  const [pageLoading, setPageLoading] = useState(!cachedBusiness);
  const [pageError, setPageError] = useState<string | null>(null);

  const [filters, setFilters] = useState<UnifiedStockHistoryFilters>({});
  const [debouncedFilters, setDebouncedFilters] = useState<UnifiedStockHistoryFilters>({});
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<UnifiedStockHistoryFilters>({});
  const [offset, setOffset] = useState(0);
  const [entries, setEntries] = useState<UnifiedStockHistoryEntry[]>(
    cachedInitialHistory?.entries || []
  );
  const [total, setTotal] = useState(cachedInitialHistory?.pagination.total || 0);
  const [entriesLoaded, setEntriesLoaded] = useState(Boolean(cachedInitialHistory));
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;

  const [reviewHistory, setReviewHistory] = useState<StockSubmissionReviewHistory | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);

  const { isSupportView } = useSupportView();
  const [restoring, setRestoring] = useState(false);
  const [loadingEditTarget, setLoadingEditTarget] = useState(false);
  const [editTargetDetail, setEditTargetDetail] = useState<StockSubmissionDetail | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<{
    title: string;
    message: string;
    summary: StockActionSummaryData;
  } | null>(null);

  const [isExporting, setIsExporting] = useState<'xlsx' | 'pdf' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const historyRequestIdRef = useRef(0);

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
        setBusiness(result.business);
        setPageLoading(false);

        const [warehouseResult, commodityResult] = await Promise.all([
          getWarehouses(),
          getCommodities(),
        ]);
        if (!mounted) return;
        setWarehouses(warehouseResult.warehouses);
        setCommodities(commodityResult.commodities);
      } catch (error) {
        if (mounted) {
          setPageError(error instanceof Error ? error.message : approvalsCopy.workspaceLoadError);
          setPageLoading(false);
        }
      }
    }
    void loadWorkspace();
    return () => {
      mounted = false;
    };
  }, [approvalsCopy.workspaceLoadError, navigate]);

  useEffect(() => {
    const hasPendingText = Boolean(
      filters.warehouseSearch ||
      filters.commoditySearch ||
      filters.actorSearch ||
      filters.supplier ||
      filters.customer
    );
    const delay = hasPendingText ? 200 : 0;
    const timer = window.setTimeout(() => {
      setDebouncedFilters(filters);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [filters]);

  const loadHistory = useCallback(async (silent = false) => {
    if (!business) return;
    const requestId = ++historyRequestIdRef.current;
    if (!silent && !peekCachedUnifiedStockHistory(debouncedFilters, PAGE_SIZE, offset)) {
      setListLoading(true);
    }
    if (!silent) {
      setListError(null);
    }
    try {
      const page = await getUnifiedStockHistory(debouncedFilters, PAGE_SIZE, offset);
      if (historyRequestIdRef.current !== requestId) return;
      setEntries(page.entries);
      setActors(page.actors);
      setTotal(page.pagination.total);
      setListError(null);
      if (
        selectedIdRef.current &&
        !page.entries.some((entry) => entry.id === selectedIdRef.current)
      ) {
        setSelectedId(null);
        setReviewHistory(null);
        setReviewsError(null);
      }
    } catch (error) {
      if (historyRequestIdRef.current !== requestId) return;
      if (!silent) {
        setListError(error instanceof Error ? error.message : approvalsCopy.stockHistoryError);
      }
    } finally {
      if (historyRequestIdRef.current === requestId) {
        setListLoading(false);
        setEntriesLoaded(true);
      }
    }
  }, [approvalsCopy.stockHistoryError, business, debouncedFilters, offset]);

  useEffect(() => {
    if (!business) return;
    void loadHistory();
  }, [business, loadHistory]);

  useQueryTagSync(
    ['stock:history'],
    () => loadHistory(true),
    { enabled: Boolean(business), pollIntervalMs: 20_000 }
  );

  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) || null,
    [entries, selectedId]
  );

  const loadReviewsForEntry = useCallback(
    async (entry: UnifiedStockHistoryEntry) => {
      setActionError(null);
      if (!entry.submissionId) {
        setReviewHistory(null);
        setReviewsLoading(false);
        setReviewsError(null);
        return;
      }

      setReviewsLoading(true);
      setReviewsError(null);
      try {
        const history = await getStockSubmissionReviews(entry.submissionId);
        if (selectedIdRef.current === entry.id) {
          setReviewHistory(history);
        }
      } catch (error) {
        if (selectedIdRef.current === entry.id) {
          setReviewHistory(null);
          setReviewsError(
            error instanceof Error ? error.message : approvalsCopy.detailLoadError
          );
        }
      } finally {
        if (selectedIdRef.current === entry.id) {
          setReviewsLoading(false);
        }
      }
    },
    [approvalsCopy.detailLoadError]
  );

  const handleSelectEntry = (entry: UnifiedStockHistoryEntry) => {
    setSelectedId(entry.id);
    setActionSuccess(null);
    void loadReviewsForEntry(entry);
  };

  const handleCloseDetail = useCallback(() => {
    setSelectedId(null);
    setReviewHistory(null);
    setReviewsError(null);
    setActionError(null);
    setEditTargetDetail(null);
  }, []);

  const handleOpenOwnerEdit = async () => {
    if (!selectedEntry?.submissionId) return;
    setLoadingEditTarget(true);
    setActionError(null);
    try {
      const submissionDetail = await getStockSubmission(selectedEntry.submissionId);
      setEditTargetDetail(submissionDetail);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : approvalsCopy.detailLoadError
      );
    } finally {
      setLoadingEditTarget(false);
    }
  };

  const handleRestoreRejected = async () => {
    const submissionId = selectedEntry?.submissionId;
    if (!submissionId || !selectedEntry) return;
    const targetEntry = selectedEntry;
    setRestoring(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await restoreStockSubmission(submissionId);
      setActionSuccess({
        title: approvalsCopy.actionAlertTitles.RESTORED,
        message: approvalsCopy.restoreSuccess,
        summary: buildStockSummaryFromHistoryEntry({
          actionLabel: approvalsCopy.reviewEventLabels.RESTORED,
          actionBadgeTone: 'sky',
          entry: targetEntry,
          partyLabels: {
            supplierLabel: approvalsCopy.supplierName,
            customerLabel: approvalsCopy.customerName,
          },
        }),
      });
      await loadHistory();
      void loadReviewsForEntry(targetEntry);
    } catch (error) {
      const apiError = error as Error & { code?: string; status?: number };
      setActionError(
        apiError.status === 409 || apiError.code === '55000'
          ? approvalsCopy.alreadyReviewed
          : apiError.message || approvalsCopy.actionError
      );
      await loadHistory();
    } finally {
      setRestoring(false);
    }
  };

  const updateFilter = <K extends keyof UnifiedStockHistoryFilters>(
    key: K,
    value: UnifiedStockHistoryFilters[K] | ''
  ) => {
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
      setIsExporting(format);
      setExportError(null);
      try {
        const blob = await exportUnifiedStockHistory(
          { ...filters, exportScope: 'STOCK_HISTORY' },
          format
        );
        const objectUrl = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = `stock-history-${new Date().toISOString().slice(0, 10)}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
      } catch (error) {
        setExportError(
          `${historyCopy.exportError} ${error instanceof Error ? error.message : ''
            }`.trim()
        );
      } finally {
        setIsExporting(null);
      }
    },
    [filters, historyCopy.exportError]
  );

  const transactionTypeLabel = useCallback(
    (entry: UnifiedStockHistoryEntry) => {
      if (entry.transactionType === 'OPENING') return historyCopy.openingTransaction;
      if (entry.transactionType === 'REVERSAL') {
        return entry.reversalOfDocumentNumber
          ? `${historyCopy.reversalTransaction} (${entry.reversalOfDocumentNumber})`
          : historyCopy.reversalTransaction;
      }
      return entry.transactionType === 'INWARD' ? approvalsCopy.inward : approvalsCopy.outward;
    },
    [
      approvalsCopy.inward,
      approvalsCopy.outward,
      historyCopy.openingTransaction,
      historyCopy.reversalTransaction,
    ]
  );

  const warehouseOptions = useMemo<FloatingComboboxOption[]>(
    () => [
      { value: '', label: approvalsCopy.allWarehouses },
      ...warehouses.map((warehouse) => ({
        value: warehouse.id,
        label: warehouse.name,
        keywords: warehouse.warehouseCode,
      })),
    ],
    [approvalsCopy.allWarehouses, warehouses]
  );

  const commodityOptions = useMemo<FloatingComboboxOption[]>(
    () => [
      { value: '', label: historyCopy.allCommodities },
      ...commodities.map((commodity) => ({
        value: commodity.id,
        label: commodity.name,
      })),
    ],
    [commodities, historyCopy.allCommodities]
  );

  const isGenericActorName = useCallback(
    (name: string, roleLabel: string): boolean => {
      const normalized = name.trim().toLowerCase();
      return (
        normalized === roleLabel.trim().toLowerCase() ||
        normalized === 'owner / admin' ||
        normalized === 'owner/admin' ||
        normalized === 'owner' ||
        normalized === 'employee'
      );
    },
    []
  );

  const actorOptions = useMemo<FloatingComboboxOption[]>(
    () => [
      { value: '', label: copy.allActors },
      ...actors.map((actor) => {
        const roleLabel =
          actor.actorRole === 'EMPLOYEE' ? historyCopy.employeeRole : historyCopy.ownerAdminRole;
        return {
          value: actor.actorUserId,
          label: isGenericActorName(actor.actorName, roleLabel)
            ? roleLabel
            : `${actor.actorName} · ${roleLabel}`,
          keywords: `${actor.actorName} ${roleLabel}`,
        };
      }),
    ],
    [actors, copy.allActors, historyCopy.employeeRole, historyCopy.ownerAdminRole, isGenericActorName]
  );

  const roleOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: '', label: copy.allRoles },
      { value: 'EMPLOYEE', label: historyCopy.employeeRole },
      { value: 'OWNER_ADMIN', label: historyCopy.ownerAdminRole },
    ],
    [copy.allRoles, historyCopy.employeeRole, historyCopy.ownerAdminRole]
  );

  const typeOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: '', label: approvalsCopy.allTypes },
      { value: 'INWARD', label: approvalsCopy.inward },
      { value: 'OUTWARD', label: approvalsCopy.outward },
      { value: 'OPENING', label: historyCopy.openingTransaction },
      { value: 'REVERSAL', label: historyCopy.reversalTransaction },
    ],
    [
      approvalsCopy.allTypes,
      approvalsCopy.inward,
      approvalsCopy.outward,
      historyCopy.openingTransaction,
      historyCopy.reversalTransaction,
    ]
  );

  const statusOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: '', label: approvalsCopy.allStatuses },
      { value: 'POSTED', label: copy.statusLabels.POSTED },
      { value: 'APPROVED', label: copy.statusLabels.APPROVED },
      { value: 'PENDING_APPROVAL', label: copy.statusLabels.PENDING_APPROVAL },
      { value: 'REJECTED', label: copy.statusLabels.REJECTED },
      { value: 'WITHDRAWN', label: copy.statusLabels.WITHDRAWN },
      { value: 'REVERSED', label: copy.statusLabels.REVERSED },
    ],
    [
      approvalsCopy.allStatuses,
      copy.statusLabels.APPROVED,
      copy.statusLabels.PENDING_APPROVAL,
      copy.statusLabels.POSTED,
      copy.statusLabels.REJECTED,
      copy.statusLabels.REVERSED,
      copy.statusLabels.WITHDRAWN,
    ]
  );

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (filters.warehouseId) {
      const name = warehouses.find((w) => w.id === filters.warehouseId)?.name;
      labels.push(`${approvalsCopy.warehouse}: ${name || filters.warehouseId}`);
    } else if (filters.warehouseSearch) {
      labels.push(`${approvalsCopy.warehouse}: ${filters.warehouseSearch}`);
    }
    if (filters.commodityId) {
      const name = commodities.find((c) => c.id === filters.commodityId)?.name;
      labels.push(`${historyCopy.commodityFilter}: ${name || filters.commodityId}`);
    } else if (filters.commoditySearch) {
      labels.push(`${historyCopy.commodityFilter}: ${filters.commoditySearch}`);
    }
    if (filters.actorUserId) {
      const actor = actors.find((a) => a.actorUserId === filters.actorUserId);
      labels.push(`${copy.enteredByFilter}: ${actor?.actorName || filters.actorUserId}`);
    } else if (filters.actorSearch) {
      labels.push(`${copy.enteredByFilter}: ${filters.actorSearch}`);
    }
    if (filters.actorRole) {
      labels.push(
        `${copy.roleFilter}: ${filters.actorRole === 'EMPLOYEE' ? historyCopy.employeeRole : historyCopy.ownerAdminRole
        }`
      );
    }
    if (filters.transactionType) {
      const typeLabel =
        typeOptions.find((o) => o.value === filters.transactionType)?.label ||
        filters.transactionType;
      labels.push(`${approvalsCopy.transactionTypeFilter}: ${typeLabel}`);
    }
    if (filters.status) {
      labels.push(`${copy.statusFilter}: ${copy.statusLabels[filters.status]}`);
    }
    if (filters.fromDate || filters.toDate) {
      labels.push(
        `${historyCopy.dateRange}: ${filters.fromDate || '—'} → ${filters.toDate || '—'}`
      );
    }
    if (filters.supplier) {
      labels.push(`${historyCopy.supplierFilter}: ${filters.supplier}`);
    }
    if (filters.customer) {
      labels.push(`${historyCopy.customerFilter}: ${filters.customer}`);
    }
    return labels;
  }, [
    actors,
    approvalsCopy.transactionTypeFilter,
    approvalsCopy.warehouse,
    commodities,
    copy.enteredByFilter,
    copy.roleFilter,
    copy.statusFilter,
    copy.statusLabels,
    filters,
    historyCopy.commodityFilter,
    historyCopy.customerFilter,
    historyCopy.dateRange,
    historyCopy.employeeRole,
    historyCopy.ownerAdminRole,
    historyCopy.supplierFilter,
    typeOptions,
    warehouses,
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const startItem = total === 0 ? 0 : offset + 1;
  const endItem = Math.min(offset + entries.length, total);

  const editEligibility = useMemo(() => {
    if (!selectedEntry || selectedEntry.entrySource !== 'SUBMISSION') return null;
    return getOwnerEditEligibility(
      selectedEntry.status,
      selectedEntry.verifiedAt,
      selectedEntry.createdAt
    );
  }, [selectedEntry]);

  const diffSummary = useMemo(() => {
    if (!selectedEntry || selectedEntry.entrySource !== 'SUBMISSION') return null;
    return computeOwnerEditDiffSummary(reviewHistory?.reviews);
  }, [reviewHistory?.reviews, selectedEntry]);

  const resolveWarehouseName = useCallback(
    (whId: string) => warehouses.find((wh) => wh.id === whId)?.name || whId.slice(0, 8),
    [warehouses]
  );
  const resolveCommodityName = useCallback(
    (commId: string) => commodities.find((c) => c.id === commId)?.name || commId.slice(0, 8),
    [commodities]
  );

  const detailContent = !selectedEntry ? (
    (listLoading || !entriesLoaded) && entries.length === 0 ? (
      <SubmissionDetailSkeleton />
    ) : (
      <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.selectEntry}</p>
    )
  ) : (
    <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClasses(selectedEntry.status)}`}
          >
            {copy.statusLabels[selectedEntry.status]}
          </span>
          {(selectedEntry.editedByOwner || diffSummary?.hasOwnerEdits) && (
            <EditedByOwnerTag label={approvalsCopy.editedByOwnerTag} />
          )}
          <span className="text-xs font-bold text-[#334155] dark:text-[#D1D5DB]">
            {transactionTypeLabel(selectedEntry)}
          </span>
          {selectedEntry.documentNumber && (
            <span className="rounded-md border border-[#E5E9EF] bg-[#F7F8F7] px-2 py-0.5 font-mono text-[11px] font-bold text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB]">
              {selectedEntry.documentNumber}
            </span>
          )}
          <span className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
            {selectedEntry.transactionDate}
          </span>
        </div>

        {diffSummary?.fields.transactionType.changed && (
          <OwnerFieldDiff
            editedLabel={approvalsCopy.editedByOwnerTag}
            originalLabel={approvalsCopy.originalLabel}
            modifiedLabel={approvalsCopy.modifiedLabel}
            before={
              diffSummary.fields.transactionType.before === 'INWARD'
                ? approvalsCopy.inward
                : approvalsCopy.outward
            }
            after={
              diffSummary.fields.transactionType.after === 'INWARD'
                ? approvalsCopy.inward
                : approvalsCopy.outward
            }
            notProvidedLabel={approvalsCopy.notProvided}
          />
        )}

        <dl className="grid grid-cols-1 gap-x-3 gap-y-2 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{copy.enteredBy}</dt>
            <dd className="break-words font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {(() => {
                const roleLabel =
                  selectedEntry.actorRole === 'EMPLOYEE'
                    ? historyCopy.employeeRole
                    : historyCopy.ownerAdminRole;
                return isGenericActorName(selectedEntry.actorName, roleLabel) ? (
                  roleLabel
                ) : (
                  <>
                    {selectedEntry.actorName}{' '}
                    <span className="ml-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] dark:bg-slate-800 dark:text-[#D1D5DB]">
                      {roleLabel}
                    </span>
                  </>
                );
              })()}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.warehouse}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedEntry.warehouseName}
              {selectedEntry.warehouseCode ? ` (${selectedEntry.warehouseCode})` : ''}
              {diffSummary?.fields.warehouse.changed && (
                <OwnerFieldDiff
                  editedLabel={approvalsCopy.editedByOwnerTag}
                  originalLabel={approvalsCopy.originalLabel}
                  modifiedLabel={approvalsCopy.modifiedLabel}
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
                  notProvidedLabel={approvalsCopy.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.referenceNumber}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedEntry.referenceNumber || approvalsCopy.notProvided}
              {diffSummary?.fields.referenceNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={approvalsCopy.editedByOwnerTag}
                  originalLabel={approvalsCopy.originalLabel}
                  modifiedLabel={approvalsCopy.modifiedLabel}
                  before={diffSummary.fields.referenceNumber.before}
                  after={diffSummary.fields.referenceNumber.after}
                  notProvidedLabel={approvalsCopy.notProvided}
                />
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.vehicleNumber}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedEntry.vehicleNumber || approvalsCopy.notProvided}
              {diffSummary?.fields.vehicleNumber.changed && (
                <OwnerFieldDiff
                  editedLabel={approvalsCopy.editedByOwnerTag}
                  originalLabel={approvalsCopy.originalLabel}
                  modifiedLabel={approvalsCopy.modifiedLabel}
                  before={diffSummary.fields.vehicleNumber.before}
                  after={diffSummary.fields.vehicleNumber.after}
                  notProvidedLabel={approvalsCopy.notProvided}
                />
              )}
            </dd>
          </div>
          {selectedEntry.transactionType === 'INWARD' || selectedEntry.supplierName ? (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.supplierName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedEntry.supplierName || selectedEntry.senderName || approvalsCopy.notProvided}
                  {diffSummary?.fields.senderName.changed && (
                    <OwnerFieldDiff
                      editedLabel={approvalsCopy.editedByOwnerTag}
                      originalLabel={approvalsCopy.originalLabel}
                      modifiedLabel={approvalsCopy.modifiedLabel}
                      before={diffSummary.fields.senderName.before}
                      after={diffSummary.fields.senderName.after}
                      notProvidedLabel={approvalsCopy.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.supplierCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedEntry.senderCity || approvalsCopy.notProvided}
                  {diffSummary?.fields.senderCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={approvalsCopy.editedByOwnerTag}
                      originalLabel={approvalsCopy.originalLabel}
                      modifiedLabel={approvalsCopy.modifiedLabel}
                      before={diffSummary.fields.senderCity.before}
                      after={diffSummary.fields.senderCity.after}
                      notProvidedLabel={approvalsCopy.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          ) : null}
          {selectedEntry.transactionType === 'OUTWARD' || selectedEntry.customerName ? (
            <>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.customerName}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedEntry.customerName || selectedEntry.receiverName || approvalsCopy.notProvided}
                  {diffSummary?.fields.receiverName.changed && (
                    <OwnerFieldDiff
                      editedLabel={approvalsCopy.editedByOwnerTag}
                      originalLabel={approvalsCopy.originalLabel}
                      modifiedLabel={approvalsCopy.modifiedLabel}
                      before={diffSummary.fields.receiverName.before}
                      after={diffSummary.fields.receiverName.after}
                      notProvidedLabel={approvalsCopy.notProvided}
                    />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.customerCity}</dt>
                <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {selectedEntry.receiverCity || approvalsCopy.notProvided}
                  {diffSummary?.fields.receiverCity.changed && (
                    <OwnerFieldDiff
                      editedLabel={approvalsCopy.editedByOwnerTag}
                      originalLabel={approvalsCopy.originalLabel}
                      modifiedLabel={approvalsCopy.modifiedLabel}
                      before={diffSummary.fields.receiverCity.before}
                      after={diffSummary.fields.receiverCity.after}
                      notProvidedLabel={approvalsCopy.notProvided}
                    />
                  )}
                </dd>
              </div>
            </>
          ) : null}
          <div>
            <dt className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.submittedAt}</dt>
            <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
              {new Date(selectedEntry.createdAt).toLocaleString()}
            </dd>
          </div>
        </dl>

        {(selectedEntry.notes || diffSummary?.fields.notes.changed) && (
          <div className="space-y-1">
            <p className="whitespace-pre-wrap text-xs text-[#475569] dark:text-[#D1D5DB]">
              <strong>{approvalsCopy.notes}:</strong> {selectedEntry.notes || approvalsCopy.notProvided}
            </p>
            {diffSummary?.fields.notes.changed && (
              <OwnerFieldDiff
                editedLabel={approvalsCopy.editedByOwnerTag}
                originalLabel={approvalsCopy.originalLabel}
                modifiedLabel={approvalsCopy.modifiedLabel}
                before={diffSummary.fields.notes.before}
                after={diffSummary.fields.notes.after}
                notProvidedLabel={approvalsCopy.notProvided}
              />
            )}
          </div>
        )}
        {(selectedEntry.ownerRemark || diffSummary?.latestRemark) && (
          <OwnerRemarkBox
            title={approvalsCopy.ownerRemarkLabel}
            remark={(selectedEntry.ownerRemark || diffSummary?.latestRemark)!}
            editedAt={selectedEntry.lastEditedAt || diffSummary?.lastEditedAt}
            editedByName={selectedEntry.lastEditedByName}
          />
        )}
        {selectedEntry.rejectionReason && (
          <p className="rounded-md bg-red-50 p-2 text-xs text-red-800 dark:bg-red-950/30 dark:text-red-200">
            <strong>{approvalsCopy.rejectionReason}:</strong> {selectedEntry.rejectionReason}
          </p>
        )}
      </div>

      <div className="p-4">
        <h3 className="mb-2.5 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">
          {approvalsCopy.commodityLines}
        </h3>
        <CommodityLinesDetailList
          items={selectedEntry.items.map((item, idx) => {
            const weights = resolveItemWeights(item);
            return {
              id: item.id,
              commodityName: item.commodityName,
              enteredQuantity: item.enteredQuantity,
              enteredUnit: item.enteredUnit,
              bagWeightKg: item.bagWeightKg,
              estimatedWeightKg: weights.estimatedWeightKg,
              actualWeight: weights.actualWeight,
              actualWeightUnit: weights.actualWeightUnit,
              actualWeightKg: weights.actualWeightKg,
              effectiveWeightKg: weights.effectiveWeightKg,
              pricePerUnit: item.pricePerUnit,
              priceUnit: item.priceUnit,
              ownerDiff: buildCommodityLineOwnerDiff(diffSummary, idx, resolveCommodityName),
            };
          })}
          labels={{
            quantity: approvalsCopy.quantity,
            unit: approvalsCopy.unit,
            estimatedWeight: approvalsCopy.normalizedKg,
            actualWeight: approvalsCopy.actualWeight,
            effectiveWeight: approvalsCopy.effectiveWeight,
            pricePerUnit: approvalsCopy.pricePerUnit,
            totalPrice: approvalsCopy.totalPrice,
            notProvided: approvalsCopy.notProvided,
            estimatedFallbackBadge: approvalsCopy.estimatedFallbackBadge,
            editedByOwnerTag: approvalsCopy.editedByOwnerTag,
            addedByOwnerTag: approvalsCopy.addedByOwnerTag,
            originalLabel: approvalsCopy.originalLabel,
            modifiedLabel: approvalsCopy.modifiedLabel,
          }}
        />
        {diffSummary && diffSummary.removedLines.length > 0 && (
          <SubmissionRemovedLinesNotice
            removedLines={diffSummary.removedLines}
            resolveCommodityName={resolveCommodityName}
            removedLabel={approvalsCopy.removedByOwnerLines}
          />
        )}
      </div>

      {selectedEntry.entrySource === 'SUBMISSION' &&
        (editEligibility?.editable ||
          editEligibility?.reason === 'AFTER_CUTOFF' ||
          selectedEntry.status === 'REJECTED') && (
          <div className="space-y-2 p-4">
            {actionError && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                {actionError}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {!isSupportView && editEligibility?.editable && (
                <button
                  type="button"
                  disabled={loadingEditTarget || restoring}
                  onClick={() => void handleOpenOwnerEdit()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#15548A]/40 bg-[#15548A]/5 px-3 text-xs font-bold text-[#15548A] hover:bg-[#15548A]/10 disabled:opacity-50 dark:border-[#383F4B] dark:bg-[#232730] dark:text-[#ECEEF2] dark:hover:bg-[#2C313A]"
                >
                  {loadingEditTarget ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Pencil className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {selectedEntry.status === 'PENDING_APPROVAL'
                      ? approvalsCopy.editAndVerifyButton
                      : approvalsCopy.editEntryButton}
                  </span>
                </button>
              )}

              {!isSupportView && selectedEntry.status === 'REJECTED' && (
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => void handleRestoreRejected()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                >
                  {restoring ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  {approvalsCopy.restore}
                </button>
              )}
            </div>

            {editEligibility?.reason === 'BEFORE_CUTOFF' && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF]">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{approvalsCopy.ownerEditEditableBeforeMidnightHint}</span>
              </p>
            )}

            {editEligibility?.reason === 'AFTER_CUTOFF' && (
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF]">
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{approvalsCopy.ownerEditLockedAfterCutoff}</span>
              </p>
            )}
          </div>
        )}

      {selectedEntry.submissionId && (
        <div className="p-4">
          <h3 className="mb-2 text-xs font-bold uppercase text-[#64748B] dark:text-[#9CA3AF]">
            {approvalsCopy.reviewHistory}
          </h3>
          {reviewsLoading ? (
            <ReviewHistoryRowsSkeleton count={2} />
          ) : reviewsError ? (
            <p role="alert" className="text-xs text-red-700 dark:text-red-300">
              {reviewsError}
            </p>
          ) : !reviewHistory?.reviews.length ? (
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.noReviews}</p>
          ) : (
            <SubmissionReviewTimeline
              reviews={reviewHistory.reviews}
              eventLabels={approvalsCopy.reviewEventLabels}
              resolveWarehouseName={resolveWarehouseName}
              resolveCommodityName={resolveCommodityName}
              priceChangesLabel={approvalsCopy.priceChanges}
              actualWeightChangesLabel={approvalsCopy.actualWeightChanges}
              remarkLabel={approvalsCopy.ownerRemarkLabel}
              notProvidedLabel={approvalsCopy.notProvided}
              fieldLabels={{
                warehouse: approvalsCopy.warehouse,
                movementType: approvalsCopy.transactionTypeLabel,
                referenceNumber: approvalsCopy.referenceNumber,
                vehicleNumber: approvalsCopy.vehicleNumber,
                supplierName: approvalsCopy.supplierName,
                supplierCity: approvalsCopy.supplierCity,
                customerName: approvalsCopy.customerName,
                customerCity: approvalsCopy.customerCity,
                notes: approvalsCopy.notes,
                commodityLine: approvalsCopy.commodityLines,
              }}
              getApprovedPriceChanges={getApprovedPriceChanges}
              getApprovedActualWeightChanges={getApprovedActualWeightChanges}
            />
          )}
        </div>
      )}
    </div>
  );

  const headerIcon = useMemo(
    () => <History className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerActions = useMemo(
    () =>
      !pageLoading && !pageError ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport('xlsx')}
            disabled={isExporting !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
          >
            {isExporting === 'xlsx' ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" />
            )}
            <span>{historyCopy.exportExcel}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport('pdf')}
            disabled={isExporting !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200 dark:hover:bg-rose-900/50"
          >
            {isExporting === 'pdf' ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            <span>{historyCopy.exportPdf}</span>
          </button>
        </div>
      ) : null,
    [handleExport, historyCopy.exportExcel, historyCopy.exportPdf, isExporting, pageError, pageLoading]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={copy.title}
          subtitle={copy.description}
          actions={headerActions}
        />

        {pageLoading ? (
          <StockHistoryPageSkeleton />
        ) : pageError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
          >
            {pageError}
          </div>
        ) : (
          <>
            {exportError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
              >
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
                          ? 'border-[#15548A] bg-[#15548A]/10 text-[#15548A] dark:border-[#4B5563] dark:bg-[#2A2F38] dark:text-[#E5E7EB]'
                          : 'border-[#CBD5E1] bg-white text-[#202B36] hover:border-[#15548A] dark:border-[#383F4B] dark:bg-[#181B20] dark:text-[#ECEEF2] dark:hover:border-[#525B6B]'
                      }`}
                    >
                      <SlidersHorizontal className="h-4 w-4 shrink-0" />
                      <span>{copy.filtersButton}</span>
                      {activeFilterLabels.length > 0 && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#15548A] px-1.5 text-[10px] font-bold tabular-nums text-white dark:bg-[#2C313A]">
                          {activeFilterLabels.length}
                        </span>
                      )}
                    </button>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#DC2626] bg-white px-3 text-xs font-semibold text-[#DC2626] shadow-2xs transition-colors hover:bg-[#DC2626]/12 dark:border-[#C84B55] dark:bg-[#181B20] dark:text-[#D96B73] dark:hover:bg-[#C84B55]/16"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{historyCopy.clearFilters}</span>
                      </button>
                    )}
                  </div>

                  {activeFilterLabels.length > 0 && (
                    <div aria-live="polite" className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                        {historyCopy.activeFilters}
                      </span>
                      {activeFilterLabels.map((label) => (
                        <span
                          key={label}
                          className="max-w-full break-words rounded-full border border-[#D7DEE7] bg-white px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#D1D5DB]"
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
            <section className="hidden lg:block space-y-4 rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  <span>{approvalsCopy.warehouseFilter}</span>
                  <FloatingCombobox
                    ariaLabel={approvalsCopy.warehouseFilter}
                    value={filters.warehouseId || ''}
                    searchValue={filters.warehouseSearch || ''}
                    placeholder={approvalsCopy.allWarehouses}
                    emptyMessage={copy.noMatchingOption}
                    clearLabel={t.datePicker.clear}
                    onSelectOption={(nextId) => {
                      setFilters((current) => ({
                        ...current,
                        warehouseId: nextId || undefined,
                        warehouseSearch: undefined,
                      }));
                      setOffset(0);
                    }}
                    onSearchChange={(text) => {
                      setFilters((current) => ({
                        ...current,
                        warehouseId: undefined,
                        warehouseSearch: text.trim() || undefined,
                      }));
                      setOffset(0);
                    }}
                    options={warehouseOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </div>

                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  <span>{historyCopy.commodityFilter}</span>
                  <FloatingCombobox
                    ariaLabel={historyCopy.commodityFilter}
                    value={filters.commodityId || ''}
                    searchValue={filters.commoditySearch || ''}
                    placeholder={historyCopy.allCommodities}
                    emptyMessage={copy.noMatchingOption}
                    clearLabel={t.datePicker.clear}
                    onSelectOption={(nextId) => {
                      setFilters((current) => ({
                        ...current,
                        commodityId: nextId || undefined,
                        commoditySearch: undefined,
                      }));
                      setOffset(0);
                    }}
                    onSearchChange={(text) => {
                      setFilters((current) => ({
                        ...current,
                        commodityId: undefined,
                        commoditySearch: text.trim() || undefined,
                      }));
                      setOffset(0);
                    }}
                    options={commodityOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </div>

                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  <span>{copy.enteredByFilter}</span>
                  <FloatingCombobox
                    ariaLabel={copy.enteredByFilter}
                    value={filters.actorUserId || ''}
                    searchValue={filters.actorSearch || ''}
                    placeholder={copy.allActors}
                    emptyMessage={copy.noMatchingOption}
                    clearLabel={t.datePicker.clear}
                    onSelectOption={(nextId) => {
                      setFilters((current) => ({
                        ...current,
                        actorUserId: nextId || undefined,
                        actorSearch: undefined,
                      }));
                      setOffset(0);
                    }}
                    onSearchChange={(text) => {
                      setFilters((current) => ({
                        ...current,
                        actorUserId: undefined,
                        actorSearch: text.trim() || undefined,
                      }));
                      setOffset(0);
                    }}
                    options={actorOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </div>

                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {copy.roleFilter}
                  <FloatingSelect
                    ariaLabel={copy.roleFilter}
                    value={filters.actorRole || ''}
                    onChange={(value) => updateFilter('actorRole', value as UnifiedStockActorRole | '')}
                    options={roleOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {approvalsCopy.transactionTypeFilter}
                  <FloatingSelect
                    ariaLabel={approvalsCopy.transactionTypeFilter}
                    value={filters.transactionType || ''}
                    onChange={(value) =>
                      updateFilter('transactionType', value as UnifiedStockHistoryType | '')
                    }
                    options={typeOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {copy.statusFilter}
                  <FloatingSelect
                    ariaLabel={copy.statusFilter}
                    value={filters.status || ''}
                    onChange={(value) =>
                      updateFilter('status', value as UnifiedStockHistoryStatus | '')
                    }
                    options={statusOptions}
                    triggerClassName="h-10 rounded-lg"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#2A2F38] sm:grid-cols-2 lg:grid-cols-5">
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  <span>{historyCopy.fromDate}</span>
                  <FloatingDatePicker
                    ariaLabel={historyCopy.fromDate}
                    value={filters.fromDate || ''}
                    max={filters.toDate}
                    onChange={(nextDate) => updateFilter('fromDate', nextDate)}
                    triggerClassName="h-10 rounded-lg"
                  />
                </div>
                <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  <span>{historyCopy.toDate}</span>
                  <FloatingDatePicker
                    ariaLabel={historyCopy.toDate}
                    value={filters.toDate || ''}
                    min={filters.fromDate}
                    onChange={(nextDate) => updateFilter('toDate', nextDate)}
                    triggerClassName="h-10 rounded-lg"
                  />
                </div>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {historyCopy.supplierFilter}
                  <input
                    type="search"
                    maxLength={100}
                    value={filters.supplier || ''}
                    onChange={(event) => updateFilter('supplier', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {historyCopy.customerFilter}
                  <input
                    type="search"
                    maxLength={100}
                    value={filters.customer || ''}
                    onChange={(event) => updateFilter('customer', event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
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
                        className={`inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors lg:w-auto ${hasActiveFilters
                          ? 'border-[#DC2626] text-[#DC2626] hover:bg-[#DC2626]/12 dark:border-[#C84B55] dark:text-[#D96B73] dark:hover:bg-[#C84B55]/16'
                          : 'border-[#D7DEE7] text-[#475569] disabled:opacity-40 dark:border-[#2A2F38] dark:text-[#D1D5DB]'
                          }`}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{historyCopy.clearFilters}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>

              {activeFilterLabels.length > 0 && (
                <div aria-live="polite" className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                    {historyCopy.activeFilters}
                  </span>
                  {activeFilterLabels.map((label) => (
                    <span
                      key={label}
                      className="max-w-full break-words rounded-full border border-[#D7DEE7] bg-[#F7F8F7] px-2.5 py-1 text-[11px] font-medium text-[#475569] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB]"
                    >
                      {label}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {listError && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {listError}
              </p>
            )}

            <SuccessDialog
              isOpen={Boolean(actionSuccess)}
              title={actionSuccess?.title || copy.title}
              message={actionSuccess?.message || null}
              summary={
                actionSuccess?.summary ? (
                  <StockActionSummaryCard data={actionSuccess.summary} />
                ) : null
              }
              onClose={() => setActionSuccess(null)}
            />

            {/* Master-Detail Split Layout: Desktop Split Grid + Mobile FloatingDetailModal */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:items-start">
              <section className="min-w-0 flex flex-col max-h-[65dvh] lg:max-h-[calc(100dvh-16rem)] rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20] overflow-hidden">
                <div className="flex shrink-0 items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {copy.listTitle}
                  </h2>
                  <span className="text-xs font-semibold tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                    {total}
                  </span>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain dashboard-scrollbar">
                  {listLoading && entries.length > 0 && (
                    <div className="h-0.5 w-full dhaanya-shimmer" aria-hidden="true" />
                  )}
                  {(listLoading || !entriesLoaded) && entries.length === 0 ? (
                    <SubmissionListRowsSkeleton count={5} />
                  ) : (
                    <div
                      key={`${JSON.stringify(debouncedFilters)}:${offset}`}
                      className="dhaanya-page-enter"
                    >
                      {entries.length === 0 ? (
                        <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.emptyList}</p>
                      ) : (
                        <ul
                          className={`divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] transition-opacity duration-150 ${
                            listLoading ? 'opacity-60' : 'opacity-100'
                          }`}
                        >
                      {entries.map((entry) => (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectEntry(entry)}
                            aria-current={selectedId === entry.id ? 'true' : undefined}
                            className={`w-full px-4 py-3 text-left transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] ${selectedId === entry.id ? 'bg-sky-50 dark:bg-[#232730]' : ''
                              }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClasses(entry.status)}`}
                                >
                                  {copy.statusLabels[entry.status]}
                                </span>
                                {entry.editedByOwner && (
                                  <EditedByOwnerTag label={approvalsCopy.editedByOwnerTag} compact />
                                )}
                                <span className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]">
                                  {transactionTypeLabel(entry)}
                                </span>
                                {entry.documentNumber && (
                                  <span className="rounded border border-[#E5E9EF] bg-[#F7F8F7] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB]">
                                    {entry.documentNumber}
                                  </span>
                                )}
                              </div>
                              <time className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                                {entry.transactionDate}
                              </time>
                            </div>

                            <div className="mt-2 grid grid-cols-1 gap-x-3 gap-y-1 text-xs sm:grid-cols-2">
                              <span className="truncate text-[#334155] dark:text-[#D1D5DB]">
                                {(() => {
                                  const roleLabel =
                                    entry.actorRole === 'EMPLOYEE'
                                      ? historyCopy.employeeRole
                                      : historyCopy.ownerAdminRole;
                                  return isGenericActorName(entry.actorName, roleLabel) ? (
                                    `${copy.enteredBy}: ${roleLabel}`
                                  ) : (
                                    <>
                                      {copy.enteredBy}: {entry.actorName}{' '}
                                      <span className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                        ({roleLabel})
                                      </span>
                                    </>
                                  );
                                })()}
                              </span>
                              <span className="truncate text-[#334155] dark:text-[#D1D5DB]">
                                {approvalsCopy.warehouse}: {entry.warehouseName}
                              </span>
                              {entry.items.length > 0 && (
                                <span className="truncate text-[#15548A] dark:text-[#E5E7EB] font-medium">
                                  {entry.items
                                    .map((item) => `${item.commodityName} (${item.enteredQuantity} ${item.enteredUnit})`)
                                    .join(', ')}
                                </span>
                              )}
                              {entry.referenceNumber && (
                                <span className="truncate text-[#64748B] dark:text-[#9CA3AF]">
                                  {entry.referenceNumber}
                                </span>
                              )}
                            </div>
                          </button>
                        </li>
                      ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>

                {total > 0 && !listError && (
                  <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E5E9EF] px-4 py-2.5 dark:border-[#2A2F38]">
                    <button
                      type="button"
                      onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                      disabled={listLoading || offset === 0}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span>{approvalsCopy.stockHistoryPrevious}</span>
                    </button>

                    <span className="text-center text-xs text-[#64748B] dark:text-[#9CA3AF]">
                      {replaceTokens(historyCopy.resultsSummary, {
                        start: String(startItem),
                        end: String(endItem),
                        total: String(total),
                      })}{' '}
                      ·{' '}
                      {replaceTokens(copy.pageSummary, {
                        page: String(currentPage),
                        totalPages: String(totalPages),
                      })}
                    </span>

                    <button
                      type="button"
                      onClick={() => setOffset(offset + PAGE_SIZE)}
                      disabled={listLoading || offset + PAGE_SIZE >= total}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                    >
                      <span>{approvalsCopy.stockHistoryNext}</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </footer>
                )}
              </section>

              <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20] overflow-hidden">
                <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                  <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {copy.detailsTitle}
                  </h2>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain dashboard-scrollbar">
                  {detailContent}
                </div>
              </section>
            </div>

            <FloatingDetailModal
              isOpen={Boolean(selectedId)}
              title={copy.detailsTitle}
              closeLabel={t.workspace.closeDialog}
              onClose={handleCloseDetail}
            >
              {detailContent}
            </FloatingDetailModal>

            {/* Floating Filters Container for Medium & Small Screens (< lg) */}
            <FloatingModalPortal
              isOpen={isFilterModalOpen}
              onClose={closeFilterModal}
              ariaLabelledBy="stock-history-filters-modal-title"
              backdropClassName="z-[90] bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain lg:hidden"
              panelClassName="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15"
            >
                    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                      <div className="min-w-0 space-y-1">
                        <div className="h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
                        <h2
                          id="stock-history-filters-modal-title"
                          className="truncate text-sm font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
                        >
                          {copy.filtersModalTitle}
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={closeFilterModal}
                        aria-label={t.workspace.closeDialog}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 pb-6 dashboard-scrollbar">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{approvalsCopy.warehouseFilter}</span>
                          <FloatingCombobox
                            ariaLabel={approvalsCopy.warehouseFilter}
                            value={draftFilters.warehouseId || ''}
                            searchValue={draftFilters.warehouseSearch || ''}
                            placeholder={approvalsCopy.allWarehouses}
                            emptyMessage={copy.noMatchingOption}
                            clearLabel={t.datePicker.clear}
                            onSelectOption={(nextId) =>
                              setDraftFilters((current) => ({
                                ...current,
                                warehouseId: nextId || undefined,
                                warehouseSearch: undefined,
                              }))
                            }
                            onSearchChange={(text) =>
                              setDraftFilters((current) => ({
                                ...current,
                                warehouseId: undefined,
                                warehouseSearch: text.trim() || undefined,
                              }))
                            }
                            options={warehouseOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{historyCopy.commodityFilter}</span>
                          <FloatingCombobox
                            ariaLabel={historyCopy.commodityFilter}
                            value={draftFilters.commodityId || ''}
                            searchValue={draftFilters.commoditySearch || ''}
                            placeholder={historyCopy.allCommodities}
                            emptyMessage={copy.noMatchingOption}
                            clearLabel={t.datePicker.clear}
                            onSelectOption={(nextId) =>
                              setDraftFilters((current) => ({
                                ...current,
                                commodityId: nextId || undefined,
                                commoditySearch: undefined,
                              }))
                            }
                            onSearchChange={(text) =>
                              setDraftFilters((current) => ({
                                ...current,
                                commodityId: undefined,
                                commoditySearch: text.trim() || undefined,
                              }))
                            }
                            options={commodityOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </div>

                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{copy.enteredByFilter}</span>
                          <FloatingCombobox
                            ariaLabel={copy.enteredByFilter}
                            value={draftFilters.actorUserId || ''}
                            searchValue={draftFilters.actorSearch || ''}
                            placeholder={copy.allActors}
                            emptyMessage={copy.noMatchingOption}
                            clearLabel={t.datePicker.clear}
                            onSelectOption={(nextId) =>
                              setDraftFilters((current) => ({
                                ...current,
                                actorUserId: nextId || undefined,
                                actorSearch: undefined,
                              }))
                            }
                            onSearchChange={(text) =>
                              setDraftFilters((current) => ({
                                ...current,
                                actorUserId: undefined,
                                actorSearch: text.trim() || undefined,
                              }))
                            }
                            options={actorOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </div>

                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {copy.roleFilter}
                          <FloatingSelect
                            ariaLabel={copy.roleFilter}
                            value={draftFilters.actorRole || ''}
                            onChange={(value) =>
                              setDraftFilters((current) => ({
                                ...current,
                                actorRole: (value as UnifiedStockActorRole) || undefined,
                              }))
                            }
                            options={roleOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {approvalsCopy.transactionTypeFilter}
                          <FloatingSelect
                            ariaLabel={approvalsCopy.transactionTypeFilter}
                            value={draftFilters.transactionType || ''}
                            onChange={(value) =>
                              setDraftFilters((current) => ({
                                ...current,
                                transactionType: (value as UnifiedStockHistoryType) || undefined,
                              }))
                            }
                            options={typeOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {copy.statusFilter}
                          <FloatingSelect
                            ariaLabel={copy.statusFilter}
                            value={draftFilters.status || ''}
                            onChange={(value) =>
                              setDraftFilters((current) => ({
                                ...current,
                                status: (value as UnifiedStockHistoryStatus) || undefined,
                              }))
                            }
                            options={statusOptions}
                            triggerClassName="h-10 rounded-lg"
                          />
                        </label>

                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{historyCopy.fromDate}</span>
                          <FloatingDatePicker
                            ariaLabel={historyCopy.fromDate}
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

                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{historyCopy.toDate}</span>
                          <FloatingDatePicker
                            ariaLabel={historyCopy.toDate}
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

                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {historyCopy.supplierFilter}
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
                            className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
                          />
                        </label>

                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {historyCopy.customerFilter}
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
                            className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                      {Object.values(draftFilters).some(Boolean) ? (
                        <button
                          type="button"
                          onClick={() => setDraftFilters({})}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DC2626] px-3 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#DC2626]/12 dark:border-[#C84B55] dark:text-[#D96B73] dark:hover:bg-[#C84B55]/16"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>{historyCopy.clearFilters}</span>
                        </button>
                      ) : (
                        <span />
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={closeFilterModal}
                          className="h-9 rounded-xl border border-[#E5E9EF] bg-white px-3.5 text-xs font-semibold text-[#202B36] transition-colors hover:bg-[#F7F8F7] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:hover:bg-[#222730]"
                        >
                          {t.warehouses.cancelButton}
                        </button>
                        <button
                          type="button"
                          onClick={applyDraftFilters}
                          className="h-9 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
                        >
                          {copy.applyFilters}
                        </button>
                      </div>
                    </div>
            </FloatingModalPortal>

            <OwnerEditSubmissionModal
              isOpen={Boolean(editTargetDetail) && !isSupportView}
              submission={editTargetDetail?.submission || null}
              items={editTargetDetail?.items || []}
              employeeName={selectedEntry?.actorName || ''}
              warehouses={warehouses}
              onClose={() => setEditTargetDetail(null)}
              onSaved={async (result) => {
                const wasPending = editTargetDetail?.submission.status === 'PENDING_APPROVAL';
                const actorName = selectedEntry?.actorName || null;
                setEditTargetDetail(null);
                const warehouseNameMap = new Map(warehouses.map((w) => [w.id, w.name]));
                const commodityNameMap = new Map(commodities.map((c) => [c.id, c.name]));
                setActionSuccess({
                  title: wasPending
                    ? approvalsCopy.actionAlertTitles.OWNER_EDITED
                    : approvalsCopy.actionAlertTitles.OWNER_EDIT_SAVED,
                  message: wasPending
                    ? approvalsCopy.ownerEditVerifiedSuccess
                    : approvalsCopy.ownerEditSavedSuccess,
                  summary: buildStockSummaryFromSubmission({
                    actionLabel: approvalsCopy.reviewEventLabels.OWNER_EDITED,
                    actionBadgeTone: 'emerald',
                    submission: result.submission,
                    items: result.items || [],
                    warehouseName:
                      warehouseNameMap.get(result.submission.warehouse_id) ||
                      result.submission.warehouse_id.slice(0, 8),
                    commodityNames: commodityNameMap,
                    actorName,
                    documentNumber: result.transaction?.document_number || null,
                    noteOrReasonLabel: result.submission.owner_remark
                      ? approvalsCopy.ownerRemarkLabel
                      : approvalsCopy.notes,
                    noteOrReasonText:
                      result.submission.owner_remark || result.submission.notes,
                    noteOrReasonTone: result.submission.owner_remark ? 'amber' : 'neutral',
                    partyLabels: {
                      supplierLabel: approvalsCopy.supplierName,
                      customerLabel: approvalsCopy.customerName,
                    },
                  }),
                });
                await loadHistory(true);
                if (selectedEntry) {
                  void loadReviewsForEntry({
                    ...selectedEntry,
                    warehouseId: result.submission.warehouse_id,
                  });
                }
              }}
            />
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
