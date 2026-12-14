import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  BusinessCommodity,
  getCommodities,
  getCurrentBusiness,
  getOwnerStockTransactions,
  getWarehouses,
  OwnerStockTransaction,
  Warehouse,
} from '../../lib/api';
import { getRoleHomeRoute, ROUTES } from '../../lib/routes';
import { StockDirectEntryForm } from './StockDirectEntryForm';

const STOCK_HISTORY_PAGE_SIZE = 20;

export const OwnerStockMovementPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [businessName, setBusinessName] = useState<string>();
  const [role, setRole] = useState<string>();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<OwnerStockTransaction[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyTotal, setHistoryTotal] = useState(0);

  const loadStockTransactions = useCallback(async (offset = 0) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await getOwnerStockTransactions(STOCK_HISTORY_PAGE_SIZE, offset);
      setTransactions(result.transactions);
      setHistoryOffset(result.pagination.offset);
      setHistoryTotal(result.pagination.total);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : t.stockApprovals.stockHistoryError);
    } finally {
      setHistoryLoading(false);
    }
  }, [t.stockApprovals.stockHistoryError]);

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

        const businessRole = result.business.role.toUpperCase();
        if (businessRole !== 'OWNER' && businessRole !== 'ADMIN') {
          navigate(getRoleHomeRoute(businessRole), { replace: true });
          return;
        }

        setBusinessName(result.business.name);
        setRole(result.business.role);
        const [warehouseResult, commodityResult] = await Promise.all([
          getWarehouses(),
          getCommodities(),
        ]);
        if (!mounted) return;
        setWarehouses(warehouseResult.warehouses);
        setCommodities(commodityResult.commodities);
      } catch (error) {
        if (mounted) {
          setPageError(error instanceof Error ? error.message : t.stockApprovals.workspaceLoadError);
        }
      } finally {
        if (mounted) setPageLoading(false);
      }
    }

    void loadWorkspace();
    return () => {
      mounted = false;
    };
  }, [navigate, t.stockApprovals.workspaceLoadError]);

  useEffect(() => {
    if (role) void loadStockTransactions();
  }, [loadStockTransactions, role]);

  const formatTransactionDate = (date: string) => {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString();
  };

  const transactionTypeLabel = (transaction: OwnerStockTransaction) => {
    if (transaction.transactionType === 'INWARD') return t.stockApprovals.inward;
    if (transaction.transactionType === 'OUTWARD') return t.stockApprovals.outward;
    return transaction.transactionType;
  };

  return (
    <WorkspaceLayout businessName={businessName} role={role}>
      <div className="space-y-6">
        <PageHeader
          icon={<ArrowLeftRight className="h-6 w-6 text-[#15548A] dark:text-[#38BDF8]" />}
          title={t.workspace.navStockMovement}
          subtitle={t.stockApprovals.directEntryDescription}
        />
        {pageLoading ? (
          <p role="status" className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
            {t.workspace.loadingBusiness}
          </p>
        ) : pageError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
            {pageError}
          </div>
        ) : (
          <>
            <StockDirectEntryForm
              warehouses={warehouses}
              commodities={commodities}
              onSubmitted={() => { void loadStockTransactions(); }}
            />
            <section className="space-y-4 rounded-lg border border-[#E5E9EF] bg-white p-4 dark:border-[#374151] dark:bg-[#1F2937] sm:p-5">
              <header className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {t.stockApprovals.stockHistoryTitle}
                </h2>
                <button
                  type="button"
                  onClick={() => { void loadStockTransactions(historyOffset); }}
                  disabled={historyLoading}
                  aria-label={t.employeeHome.retryButton}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#D7DEE7] text-[#15548A] disabled:opacity-50 dark:border-[#374151] dark:text-[#7DD3FC]"
                >
                  <RefreshCw className={`h-4 w-4 ${historyLoading ? 'animate-spin' : ''}`} />
                </button>
              </header>
              {historyLoading ? (
                <p role="status" className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.stockApprovals.stockHistoryLoading}
                </p>
              ) : historyError ? (
                <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {t.stockApprovals.stockHistoryError} {historyError}
                </div>
              ) : transactions.length === 0 ? (
                <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.stockApprovals.stockHistoryEmpty}
                </p>
              ) : (
                <div className="space-y-3">
                  {transactions.map((transaction) => (
                    <article
                      key={transaction.id}
                      className="rounded-md border border-[#E5E9EF] p-3 dark:border-[#374151]"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                            {transaction.documentNumber} · {transactionTypeLabel(transaction)}
                          </p>
                          <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            {transaction.warehouseName} · {formatTransactionDate(transaction.transactionDate)}
                            {transaction.referenceNumber ? ` · ${transaction.referenceNumber}` : ''}
                          </p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          {transaction.status}
                        </span>
                      </div>
                      <ul className="mt-3 space-y-1">
                        {transaction.entries.map((entry) => (
                          <li key={entry.id} className="text-sm text-[#475569] dark:text-[#CBD5E1]">
                            {entry.commodityName}: {entry.enteredQuantity} {entry.enteredUnit}
                            {entry.enteredUnit === 'BAG' && entry.bagWeightKg !== null
                              ? ` (${entry.bagWeightKg} kg/bag)`
                              : ''}
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                </div>
              )}
              {historyTotal > STOCK_HISTORY_PAGE_SIZE && !historyError ? (
                <div className="flex items-center justify-between border-t border-[#E5E9EF] pt-3 dark:border-[#374151]">
                  <button
                    type="button"
                    onClick={() => { void loadStockTransactions(Math.max(0, historyOffset - STOCK_HISTORY_PAGE_SIZE)); }}
                    disabled={historyLoading || historyOffset === 0}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-[#15548A] disabled:opacity-40 dark:text-[#7DD3FC]"
                  >
                    <ChevronLeft className="h-4 w-4" />{t.stockApprovals.stockHistoryPrevious}
                  </button>
                  <span className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                    {historyOffset + 1}–{Math.min(historyOffset + transactions.length, historyTotal)} / {historyTotal}
                  </span>
                  <button
                    type="button"
                    onClick={() => { void loadStockTransactions(historyOffset + STOCK_HISTORY_PAGE_SIZE); }}
                    disabled={historyLoading || historyOffset + STOCK_HISTORY_PAGE_SIZE >= historyTotal}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-[#15548A] disabled:opacity-40 dark:text-[#7DD3FC]"
                  >
                    {t.stockApprovals.stockHistoryNext}<ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </section>
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
