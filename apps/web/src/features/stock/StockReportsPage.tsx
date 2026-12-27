import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileBarChart2,
  FileSpreadsheet,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  StockReportDetailSkeleton,
  StockReportsPageSkeleton,
} from '../../components/ShimmerSkeletons';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { useSupportView } from '../../lib/supportMode';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { resolveItemWeights } from './stock-weights';
import {
  BusinessData,
  exportStockReport,
  generateStockReport,
  getCurrentBusiness,
  getStockReportDetail,
  getStockReports,
  peekCachedCurrentBusiness,
  peekCachedStockReportDetail,
  peekCachedStockReports,
  MovementSourceType,
  ReportFrequency,
  ReportScheduleInfo,
  ReportTriggerSource,
  StockReportDetail,
  StockReportListItem,
} from '../../lib/api';

const FREQUENCIES: ReportFrequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
const PAGE_SIZE = 10;

function triggerBadgeClasses(source: ReportTriggerSource, isLive: boolean): string {
  if (isLive || source === 'MANUAL') {
    return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
  }
  if (source === 'SCHEDULED') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
  }
  return 'border-sky-200 bg-sky-50 text-sky-800 dark:border-[#3A404C] dark:bg-[#232730] dark:text-[#E5E7EB]';
}

function sourceBadgeClasses(source: MovementSourceType): string {
  if (source === 'APPROVED_MOVEMENT') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
  }
  if (source === 'OWNER_DIRECT_ENTRY') {
    return 'border-sky-200 bg-sky-50 text-sky-800 dark:border-[#3A404C] dark:bg-[#232730] dark:text-[#E5E7EB]';
  }
  return 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-200';
}

export const StockReportsPage: React.FC = () => {
  const { t } = useTranslation();
  const { isSupportView } = useSupportView();
  const copy = t.stockReports;
  const approvalsCopy = t.stockApprovals;
  const historyCopy = t.warehouseHistory;
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedInitialReports = peekCachedStockReports('DAILY', PAGE_SIZE, 0);

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [pageLoading, setPageLoading] = useState(!cachedBusiness);
  const [pageError, setPageError] = useState<string | null>(null);

  const [activeType, setActiveType] = useState<ReportFrequency>('DAILY');
  const [offset, setOffset] = useState(0);

  const [reports, setReports] = useState<StockReportListItem[]>(
    cachedInitialReports?.reports || []
  );
  const [total, setTotal] = useState(cachedInitialReports?.pagination.total || 0);
  const [schedules, setSchedules] = useState<Record<ReportFrequency, ReportScheduleInfo> | null>(
    cachedInitialReports?.schedules || null
  );
  const [listLoading, setListLoading] = useState(!cachedInitialReports);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedReportId;

  const [reportDetail, setReportDetail] = useState<StockReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [isGeneratingLive, setIsGeneratingLive] = useState(false);
  const [liveSuccessMessage, setLiveSuccessMessage] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const listRequestIdRef = useRef(0);
  const detailRequestIdRef = useRef(0);

  // Stage 1: Verify business & owner/admin membership, unlock shell & tabs immediately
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

  const loadReportsList = useCallback(async (silent = false) => {
    if (!business) return;
    const requestId = ++listRequestIdRef.current;
    if (!silent && !peekCachedStockReports(activeType, PAGE_SIZE, offset)) {
      setListLoading(true);
    }
    if (!silent) {
      setListError(null);
    }
    try {
      const page = await getStockReports(activeType, PAGE_SIZE, offset);
      if (listRequestIdRef.current !== requestId) return;
      setReports(page.reports);
      setSchedules(page.schedules);
      setTotal(page.pagination.total);
      setListError(null);
      if (
        selectedIdRef.current &&
        !page.reports.some((item) => item.id === selectedIdRef.current || item.slug === selectedIdRef.current)
      ) {
        setSelectedReportId(null);
        setReportDetail(null);
        setDetailError(null);
      } else if (silent && selectedIdRef.current) {
        const currentSelected = page.reports.find(
          (item) => item.id === selectedIdRef.current || item.slug === selectedIdRef.current
        );
        if (currentSelected) {
          const lookupId = currentSelected.slug || currentSelected.id;
          void getStockReportDetail(lookupId)
            .then((freshDetail) => {
              if (selectedIdRef.current === (currentSelected.id || currentSelected.slug)) {
                setReportDetail(freshDetail);
              }
            })
            .catch(() => {
              // Preserve existing open report detail on background sync error.
            });
        }
      }
    } catch (error) {
      if (listRequestIdRef.current !== requestId) return;
      if (!silent) {
        setListError(error instanceof Error ? error.message : copy.loadError);
      }
    } finally {
      if (listRequestIdRef.current === requestId) {
        setListLoading(false);
      }
    }
  }, [activeType, business, copy.loadError, offset]);

  // Stage 2: Load reports for active frequency & offset independently
  useEffect(() => {
    if (!business) return;
    void loadReportsList();
  }, [business, loadReportsList]);

  useQueryTagSync(
    ['stock:reports'],
    () => loadReportsList(true),
    { enabled: Boolean(business), pollIntervalMs: 30_000 }
  );

  const handleSelectReport = useCallback(async (item: StockReportListItem) => {
    const requestId = ++detailRequestIdRef.current;
    const targetId = item.id || item.slug;
    const lookupId = item.slug || item.id;
    const cachedDetail = peekCachedStockReportDetail(lookupId);
    setSelectedReportId(targetId);
    if (cachedDetail) {
      setReportDetail(cachedDetail);
      setDetailLoading(false);
    } else {
      setDetailLoading(true);
    }
    setDetailError(null);
    setExportError(null);
    try {
      const detail = await getStockReportDetail(lookupId);
      if (detailRequestIdRef.current !== requestId) return;
      setReportDetail(detail);
    } catch (error) {
      if (detailRequestIdRef.current !== requestId) return;
      setReportDetail(null);
      setDetailError(error instanceof Error ? error.message : copy.loadError);
    } finally {
      if (detailRequestIdRef.current === requestId) {
        setDetailLoading(false);
      }
    }
  }, [copy.loadError]);

  const handleCloseDetail = useCallback(() => {
    setSelectedReportId(null);
    setReportDetail(null);
    setDetailError(null);
  }, []);

  const handleGenerateLive = useCallback(async () => {
    if (isGeneratingLive) return;
    setIsGeneratingLive(true);
    setListError(null);
    setLiveSuccessMessage(null);
    try {
      const generated = await generateStockReport(activeType, 'CURRENT');
      setOffset(0);
      await loadReportsList();
      if (generated) {
        setSelectedReportId(generated.id || generated.slug);
        setReportDetail(generated);
      }
      setLiveSuccessMessage(copy.liveGeneratedSuccess);
    } catch (error) {
      setListError(error instanceof Error ? error.message : copy.loadError);
    } finally {
      setIsGeneratingLive(false);
    }
  }, [activeType, copy.liveGeneratedSuccess, copy.loadError, isGeneratingLive, loadReportsList]);

  const handleExport = useCallback(
    async (item: Pick<StockReportListItem, 'id' | 'slug' | 'reportType' | 'periodKey' | 'businessName'>, format: 'xlsx' | 'pdf') => {
      const targetId = item.slug || item.id;
      const busyKey = `${targetId}:${format}`;
      setExportingKey(busyKey);
      setExportError(null);
      try {
        const blob = await exportStockReport(targetId, format);
        const objectUrl = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        const safeBiz = (item.businessName || 'dhaanyaos')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'business';
        anchor.download = `${safeBiz}-${item.reportType.toLowerCase()}-stock-report-${item.periodKey}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
      } catch (error) {
        setExportError(error instanceof Error ? error.message : copy.exportError);
      } finally {
        setExportingKey(null);
      }
    },
    [copy.exportError]
  );

  const handleSwitchType = (nextType: ReportFrequency) => {
    if (nextType === activeType) return;
    setActiveType(nextType);
    setOffset(0);
    setSelectedReportId(null);
    setReportDetail(null);
    setDetailError(null);
    setLiveSuccessMessage(null);
    setExportError(null);

    const cachedNext = peekCachedStockReports(nextType, PAGE_SIZE, 0);
    if (cachedNext) {
      setReports(cachedNext.reports);
      setSchedules(cachedNext.schedules);
      setTotal(cachedNext.pagination.total);
      setListLoading(false);
    } else {
      setReports([]);
      setTotal(0);
      setListLoading(true);
    }
  };

  const activeSchedule = schedules?.[activeType];
  const startEntry = total === 0 ? 0 : offset + 1;
  const endEntry = Math.min(offset + PAGE_SIZE, total);

  const headerIcon = useMemo(
    () => <FileBarChart2 className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerActions = useMemo(
    () =>
      !pageLoading && !pageError && !isSupportView ? (
        <button
          type="button"
          onClick={() => void handleGenerateLive()}
          disabled={isGeneratingLive}
          className="inline-flex items-center gap-2 rounded-xl bg-[#15548A] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#10426e] disabled:opacity-60 dark:bg-[#2C313A] dark:hover:bg-[#363C47] sm:text-sm"
        >
          {isGeneratingLive ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          <span>{isGeneratingLive ? copy.generatingLive : copy.generateLiveButton}</span>
        </button>
      ) : null,
    [copy.generateLiveButton, copy.generatingLive, handleGenerateLive, isGeneratingLive, isSupportView, pageError, pageLoading]
  );

  const renderDetailContent = () => {
    if (detailLoading) {
      return <StockReportDetailSkeleton />;
    }
    if (detailError) {
      return (
        <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-300">
          {detailError}
        </p>
      );
    }
    if (!reportDetail) {
      if (listLoading && reports.length === 0) {
        return <StockReportDetailSkeleton />;
      }
      return (
        <p className="p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">
          {copy.selectReport}
        </p>
      );
    }

    return (
      <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
        {/* Report Header + Export Buttons + KPI Grid */}
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
                  {reportDetail.periodLabel}
                </h3>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${triggerBadgeClasses(
                    reportDetail.triggerSource,
                    reportDetail.isLiveSnapshot
                  )}`}
                >
                  {copy.triggerLabels[reportDetail.triggerSource]}
                </span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                {reportDetail.periodStartDate} → {reportDetail.periodEndDate} · {copy.generatedAtLabel}: {reportDetail.generatedAtIst}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExport(reportDetail, 'xlsx')}
                disabled={exportingKey !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
              >
                {exportingKey === `${reportDetail.slug || reportDetail.id}:xlsx` ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                )}
                <span>{copy.exportExcel}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExport(reportDetail, 'pdf')}
                disabled={exportingKey !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200 dark:hover:bg-rose-900/50"
              >
                {exportingKey === `${reportDetail.slug || reportDetail.id}:pdf` ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileText className="h-3.5 w-3.5" />
                )}
                <span>{copy.exportPdf}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {copy.approvedMovementsLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                {reportDetail.summary.approvedMovementCount}
              </p>
            </div>
            <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {copy.directEntriesLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                {reportDetail.summary.directEntryCount}
              </p>
            </div>
            <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {copy.openingStockLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                {formatStockTonnes(reportDetail.summary.openingTotalStockKg)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {copy.periodInwardLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                +{formatStockTonnes(reportDetail.summary.totalInwardKg)}
              </p>
            </div>
            <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
              <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {copy.periodOutwardLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B]">
                -{formatStockTonnes(reportDetail.summary.totalOutwardKg)}
              </p>
            </div>
            <div className="rounded-xl border border-[#15548A]/25 bg-[#15548A]/8 p-2.5 dark:border-[#3A404C] dark:bg-[#232730]">
              <p className="text-[11px] font-semibold text-[#15548A] dark:text-[#D1D5DB]">
                {copy.currentStockLabel}
              </p>
              <p className="mt-0.5 text-base font-extrabold tabular-nums text-[#15548A] dark:text-[#ECEEF2]">
                {formatStockTonnes(reportDetail.summary.closingTotalStockKg)}
              </p>
            </div>
          </div>
        </div>

        {/* Warehouse & Commodity Stock Balances After Changes */}
        <div className="p-4">
          <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
            {copy.balancesSectionTitle}
          </h4>
          {reportDetail.warehouseBalances.length === 0 ? (
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{copy.noBalances}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E9EF] text-[10px] uppercase text-[#64748B] dark:border-[#2A2F38] dark:text-[#9CA3AF]">
                  <tr>
                    <th className="py-2 pr-2">{copy.warehouseHeader}</th>
                    <th className="py-2 pr-2">{copy.commodityHeader}</th>
                    <th className="py-2 pr-2 text-right">{copy.openingHeader}</th>
                    <th className="py-2 pr-2 text-right">{copy.inwardHeader}</th>
                    <th className="py-2 pr-2 text-right">{copy.outwardHeader}</th>
                    <th className="py-2 pr-2 text-right">{copy.closingHeader}</th>
                    <th className="py-2 pl-2">{t.stockHistory.enteredBy}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
                  {reportDetail.warehouseBalances.map((row) => (
                    <tr key={`${row.warehouseId}-${row.commodityId}`}>
                      <td className="py-2 pr-2 font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                        {row.warehouseName}
                      </td>
                      <td className="py-2 pr-2 text-[#475569] dark:text-[#D1D5DB]">
                        {row.commodityName}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                        {formatStockTonnes(row.openingStockKg)}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                        +{formatStockTonnes(row.periodInwardKg)}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums text-amber-700 dark:text-[#F4B51B]">
                        -{formatStockTonnes(row.periodOutwardKg)}
                      </td>
                      <td className="py-2 pr-2 text-right font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                        {formatStockTonnes(row.closingStockKg)}
                      </td>
                      <td className="py-2 pl-2 text-[11px] text-[#475569] dark:text-[#D1D5DB]">
                        {row.lastActorName ? (
                          <span>
                            <strong className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                              {row.lastActorName}
                            </strong>{' '}
                            (
                            {row.lastActorRole === 'EMPLOYEE'
                              ? historyCopy.employeeRole
                              : historyCopy.ownerAdminRole}
                            )
                            {row.lastDocumentNumber ? ` · ${row.lastDocumentNumber}` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Movements by User Breakdown */}
        {(reportDetail.actorSummaries || []).length > 0 && (
          <div className="p-4">
            <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
              {t.stockHistory.enteredBy}
            </h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(reportDetail.actorSummaries || []).map((actor) => (
                <div
                  key={actor.actorUserId}
                  className="rounded-xl border border-[#E5E9EF] bg-[#FAFBFC] px-3 py-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {actor.actorName}
                    </span>
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-semibold text-[#334155] dark:bg-[#232730] dark:text-[#D1D5DB]">
                      {actor.actorRole === 'EMPLOYEE'
                        ? historyCopy.employeeRole
                        : historyCopy.ownerAdminRole}
                      {actor.employeeCode ? ` · ${actor.employeeCode}` : ''}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#475569] dark:text-[#D1D5DB]">
                    <span>
                      {copy.approvedMovementsLabel}: <strong>{actor.approvedMovementCount}</strong>
                    </span>
                    <span>
                      {copy.directEntriesLabel}: <strong>{actor.directEntryCount}</strong>
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300">
                      +{formatStockTonnes(actor.totalInwardKg)}
                    </span>
                    <span className="text-amber-700 dark:text-[#F4B51B]">
                      -{formatStockTonnes(actor.totalOutwardKg)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Approved Movements & Owner Direct Entries */}
        <div className="p-4">
          <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
            {copy.movementsSectionTitle}
          </h4>
          {reportDetail.movements.length === 0 ? (
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{copy.noMovements}</p>
          ) : (
            <ul className="space-y-3">
              {reportDetail.movements.map((mv) => {
                const roleLabel =
                  mv.actorRole === 'EMPLOYEE'
                    ? historyCopy.employeeRole
                    : historyCopy.ownerAdminRole;
                const partyLabel =
                  mv.supplierName || mv.transactionType === 'INWARD'
                    ? approvalsCopy.supplierName
                    : approvalsCopy.customerName;
                return (
                  <li
                    key={mv.transactionId}
                    className="rounded-xl border border-[#E5E9EF] bg-[#FAFBFC] p-3.5 text-xs dark:border-[#2A2F38] dark:bg-[#13161B] space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-[#E5E9EF] bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#15548A] dark:border-[#3A404C] dark:bg-[#181B20] dark:text-[#E5E7EB]">
                          {mv.documentNumber}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${sourceBadgeClasses(
                            mv.source
                          )}`}
                        >
                          {mv.source === 'APPROVED_MOVEMENT'
                            ? copy.sourceApproved
                            : mv.source === 'OWNER_DIRECT_ENTRY'
                              ? copy.sourceDirect
                              : copy.sourceReversal}
                        </span>
                        <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.transactionType}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            mv.status === 'REVERSED'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200'
                              : 'bg-slate-200/70 text-slate-700 dark:bg-[#232730] dark:text-[#D1D5DB]'
                          }`}
                        >
                          {mv.status}
                        </span>
                        {mv.reversalOfDocumentNumber && (
                          <span className="rounded bg-violet-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-200">
                            {mv.reversalOfDocumentNumber}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF]">
                        {mv.postedAtIst}
                      </span>
                    </div>

                    <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {approvalsCopy.warehouse}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.warehouseName}
                          {mv.warehouseCode ? ` (${mv.warehouseCode})` : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {t.stockHistory.enteredBy}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.actorName}{' '}
                          <span className="font-normal text-[#64748B] dark:text-[#9CA3AF]">
                            ({roleLabel}{mv.actorEmployeeCode ? ` · ${mv.actorEmployeeCode}` : ''})
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {approvalsCopy.transactionDate}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.transactionDate}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {partyLabel}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.partyName
                            ? `${mv.partyName}${mv.partyCity ? ` (${mv.partyCity})` : ''}`
                            : approvalsCopy.notProvided}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {approvalsCopy.vehicleNumber}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.vehicleNumber || approvalsCopy.notProvided}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase text-[#64748B] dark:text-[#9CA3AF]">
                          {approvalsCopy.referenceNumber}
                        </dt>
                        <dd className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.referenceNumber || approvalsCopy.notProvided}
                        </dd>
                      </div>
                    </dl>

                    {mv.submittedAtIst && (
                      <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                        <strong>{approvalsCopy.submittedAt}:</strong> {mv.submittedAtIst}
                      </p>
                    )}

                    {mv.notes && (
                      <p className="rounded-lg border border-[#E5E9EF] bg-white px-2.5 py-1.5 text-[11px] text-[#475569] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#D1D5DB]">
                        <strong>{approvalsCopy.notes}:</strong> {mv.notes}
                      </p>
                    )}

                    {mv.items.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-[#E5E9EF] bg-white dark:border-[#2A2F38] dark:bg-[#181B20]">
                        <table className="w-full text-left text-[11px]">
                          <thead className="border-b border-[#E5E9EF] text-[10px] uppercase text-[#64748B] dark:border-[#2A2F38] dark:text-[#9CA3AF]">
                            <tr>
                              <th className="px-2.5 py-1.5">{approvalsCopy.commodity}</th>
                              <th className="px-2.5 py-1.5">{approvalsCopy.quantity}</th>
                              <th className="px-2.5 py-1.5 text-right">{approvalsCopy.normalizedKg}</th>
                              <th className="px-2.5 py-1.5">{approvalsCopy.actualWeight}</th>
                              <th className="px-2.5 py-1.5 text-right">{approvalsCopy.effectiveWeight}</th>
                              <th className="px-2.5 py-1.5 text-right">{approvalsCopy.pricePerUnit}</th>
                              <th className="px-2.5 py-1.5 text-right">{approvalsCopy.totalPrice}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
                            {mv.items.map((item) => {
                              const weights = resolveItemWeights(item);
                              return (
                                <tr key={item.id}>
                                  <td className="px-2.5 py-1.5 font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                                    {item.commodityName}
                                  </td>
                                  <td className="px-2.5 py-1.5 tabular-nums text-[#334155] dark:text-[#D1D5DB]">
                                    {item.enteredQuantity} {item.enteredUnit}
                                    {item.enteredUnit === 'BAG' && item.bagWeightKg !== null
                                      ? ` (${item.bagWeightKg} kg/bag)`
                                      : ''}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right tabular-nums text-[#475569] dark:text-[#D1D5DB]">
                                    {formatStockTonnes(weights.estimatedWeightKg)}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-[#334155] dark:text-[#D1D5DB]">
                                    {weights.actualWeightKg !== null
                                      ? formatStockTonnes(weights.actualWeightKg)
                                      : approvalsCopy.notProvided}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right tabular-nums font-medium text-[#202B36] dark:text-[#ECEEF2]">
                                    {item.signedQuantityKg >= 0 ? '+' : ''}
                                    {formatStockTonnes(item.signedQuantityKg)}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right tabular-nums text-[#475569] dark:text-[#D1D5DB]">
                                    {item.pricePerUnit !== null && item.priceUnit
                                      ? `₹${item.pricePerUnit.toLocaleString('en-IN', { maximumFractionDigits: 4 })} / ${item.priceUnit}`
                                      : approvalsCopy.notProvided}
                                  </td>
                                  <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-[#15548A] dark:text-[#E5E7EB]">
                                    {item.lineTotalPrice !== null
                                      ? `₹${item.lineTotalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                      : approvalsCopy.notProvided}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] font-bold">
                      <span className="text-[#475569] dark:text-[#D1D5DB]">
                        {approvalsCopy.totalQuantity}:{' '}
                        <span className="tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                          {mv.netQuantityKg >= 0 ? '+' : ''}
                          {formatStockTonnes(mv.netQuantityKg)}
                        </span>
                      </span>
                      {mv.totalPrice !== null && (
                        <span className="text-[#15548A] dark:text-[#E5E7EB]">
                          {approvalsCopy.totalPrice}:{' '}
                          <span className="tabular-nums">
                            ₹
                            {mv.totalPrice.toLocaleString('en-IN', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    );
  };

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={copy.title}
          subtitle={copy.subtitle}
          actions={headerActions}
        />

        {pageError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
          >
            {pageError}
          </div>
        ) : (
          <>
            {/* Frequency Tabs & IST Schedule Banner */}
            <div className="flex flex-col gap-3 rounded-2xl border border-[#D7DEE7] bg-white p-3.5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={copy.title}>
                {FREQUENCIES.map((freq) => {
                  const selected = freq === activeType;
                  return (
                    <button
                      key={freq}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => handleSwitchType(freq)}
                      className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                        selected
                          ? 'bg-[#15548A] text-white shadow-xs dark:bg-[#2C313A] dark:text-[#ECEEF2]'
                          : 'bg-[#F7F8F7] text-[#475569] hover:bg-[#E5E9EF]/70 dark:bg-[#13161B] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]'
                      }`}
                    >
                      {copy.tabs[freq]}
                    </button>
                  );
                })}
              </div>

              <div
                key={activeType}
                className="flex flex-wrap items-center gap-2 text-xs text-[#475569] dark:text-[#D1D5DB] dhaanya-page-enter"
              >
                <CalendarClock className="h-4 w-4 shrink-0 text-[#258DB1] dark:text-[#9CA3AF]" />
                <span className="font-semibold">{copy.scheduleDescriptions[activeType]}</span>
                {activeSchedule && (
                  <span className="rounded-full border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-0.5 text-[11px] font-medium text-[#64748B] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF]">
                    {copy.nextScheduledLabel}: {activeSchedule.nextRunIstLabel}
                  </span>
                )}
              </div>
            </div>

            <SuccessDialog
              isOpen={Boolean(liveSuccessMessage)}
              title={copy.title}
              message={liveSuccessMessage}
              onClose={() => setLiveSuccessMessage(null)}
            />

            {exportError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
              >
                {exportError}
              </p>
            )}

            {listError && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
              >
                {listError}
              </p>
            )}

            <div key={activeType} className="dhaanya-page-enter">
              {pageLoading || (listLoading && reports.length === 0) ? (
                <StockReportsPageSkeleton />
              ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(360px,1.05fr)] lg:items-start">
                {/* Left Pane: Reports List */}
                <section className="flex max-h-[68dvh] min-w-0 flex-col overflow-hidden rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20] lg:max-h-[calc(100dvh-16rem)]">
                  <div className="flex shrink-0 items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                    <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {copy.listTitle}
                    </h2>
                    <span className="text-xs font-semibold tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                      {total}
                    </span>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain dashboard-scrollbar">
                    {listLoading && reports.length > 0 && (
                      <div className="h-0.5 w-full dhaanya-shimmer" aria-hidden="true" />
                    )}
                    {reports.length === 0 ? (
                      <div className="p-6 text-center space-y-2">
                        <p className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                          {copy.emptyTitle}
                        </p>
                        <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                          {copy.emptyDesc}
                        </p>
                      </div>
                    ) : (
                      <ul
                        className={`divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] transition-opacity duration-150 ${
                          listLoading ? 'opacity-60' : 'opacity-100'
                        }`}
                      >
                        {reports.map((item) => {
                          const itemKey = item.id || item.slug;
                          const isSelected =
                            selectedReportId === item.id || selectedReportId === item.slug;
                          const slugOrId = item.slug || item.id;
                          return (
                            <li
                              key={itemKey}
                              className={`p-4 transition-colors ${
                                isSelected
                                  ? 'bg-sky-50/90 dark:bg-[#232730]'
                                  : 'hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229]'
                              }`}
                            >
                              <div className="space-y-2.5">
                                <button
                                  type="button"
                                  onClick={() => void handleSelectReport(item)}
                                  aria-current={isSelected ? 'true' : undefined}
                                  className="w-full text-left focus-visible:outline-none"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
                                      {item.periodLabel}
                                    </span>
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${triggerBadgeClasses(
                                        item.triggerSource,
                                        item.isLiveSnapshot
                                      )}`}
                                    >
                                      {copy.triggerLabels[item.triggerSource]}
                                    </span>
                                  </div>

                                  <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                                    {item.periodStartDate} → {item.periodEndDate} · {copy.scheduledForLabel}:{' '}
                                    {item.scheduledForIst}
                                  </p>

                                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                                    <span className="text-[#475569] dark:text-[#D1D5DB]">
                                      {copy.approvedMovementsLabel}:{' '}
                                      <strong className="tabular-nums text-emerald-700 dark:text-emerald-300">
                                        {item.summary.approvedMovementCount}
                                      </strong>
                                    </span>
                                    <span className="text-[#475569] dark:text-[#D1D5DB]">
                                      {copy.directEntriesLabel}:{' '}
                                      <strong className="tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                                        {item.summary.directEntryCount}
                                      </strong>
                                    </span>
                                    <span className="text-[#475569] dark:text-[#D1D5DB]">
                                      {copy.currentStockLabel}:{' '}
                                      <strong className="tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                                        {formatStockTonnes(item.summary.closingTotalStockKg)}
                                      </strong>
                                    </span>
                                  </div>
                                </button>

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleExport(item, 'xlsx')}
                                    disabled={exportingKey !== null}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200 dark:hover:bg-emerald-900/50"
                                  >
                                    {exportingKey === `${slugOrId}:xlsx` ? (
                                      <RefreshCw className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <FileSpreadsheet className="h-3 w-3" />
                                    )}
                                    <span>{copy.exportExcel}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleExport(item, 'pdf')}
                                    disabled={exportingKey !== null}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200 dark:hover:bg-rose-900/50"
                                  >
                                    {exportingKey === `${slugOrId}:pdf` ? (
                                      <RefreshCw className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <FileText className="h-3 w-3" />
                                    )}
                                    <span>{copy.exportPdf}</span>
                                  </button>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  {total > 0 && (
                    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#E5E9EF] px-4 py-2.5 dark:border-[#2A2F38]">
                      <button
                        type="button"
                        onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                        disabled={listLoading || offset === 0}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        <span>{approvalsCopy.stockHistoryPrevious}</span>
                      </button>
                      <span className="text-xs font-medium tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                        {startEntry}–{endEntry} / {total}
                      </span>
                      <button
                        type="button"
                        onClick={() => setOffset(offset + PAGE_SIZE)}
                        disabled={listLoading || offset + PAGE_SIZE >= total}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                      >
                        <span>{approvalsCopy.stockHistoryNext}</span>
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </footer>
                  )}
                </section>

                {/* Right Pane (Desktop): Detailed Stock Report */}
                <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20] overflow-hidden">
                  <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                    <h2 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {copy.detailsTitle}
                    </h2>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain dashboard-scrollbar">
                    {renderDetailContent()}
                  </div>
                </section>
              </div>
              )}
            </div>

            {/* Mobile & Medium Screens Floating Detail Container */}
            <FloatingDetailModal
              isOpen={Boolean(selectedReportId)}
              title={copy.detailsTitle}
              closeLabel={t.workspace.closeDialog}
              onClose={handleCloseDetail}
            >
              {renderDetailContent()}
            </FloatingDetailModal>
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
