import React, { useCallback, useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2,
  Sparkles,
  AlertTriangle,
  Warehouse as WarehouseIcon,
  ArrowRight,
  CreditCard,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { OwnerBillingModal, getBillingStatusTone } from '../../components/OwnerBillingModal';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { CommodityStockOverview } from './CommodityStockOverview';
import {
  DashboardStockOverviewSkeleton,
  OwnerDashboardSkeleton,
} from '../../components/ShimmerSkeletons';
import {
  getCurrentBusiness,
  getStockOverview,
  getWarehouses,
  peekCachedCurrentBusiness,
  peekCachedStockOverview,
  peekCachedWarehouses,
  BusinessBillingSummary,
  BusinessData,
  StockOverviewResponse,
  Warehouse,
} from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { consumeOwnerDashboardNotice } from '../../lib/ownerDashboardNotice';

export const AuthenticatedPlaceholder: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedWarehousesRes = peekCachedWarehouses();
  const cachedOverview = peekCachedStockOverview();

  const [isLoading, setIsLoading] = useState(!cachedBusiness);
  const [isSummaryLoading, setIsSummaryLoading] = useState(
    !(cachedBusiness && cachedWarehousesRes && cachedOverview)
  );
  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [billingSummary, setBillingSummary] = useState<BusinessBillingSummary | null>(
    cachedBusinessRes?.billingSummary ?? null
  );
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehousesRes?.warehouses || []);
  const [stockOverview, setStockOverview] = useState<StockOverviewResponse | null>(
    cachedOverview || null
  );
  const [showSetupNotice, setShowSetupNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warehouseSummaryError, setWarehouseSummaryError] = useState<string | null>(null);
  const [stockOverviewError, setStockOverviewError] = useState<string | null>(null);

  const loadBusinessData = useCallback(
    async (silent = false) => {
      if (!user?.id) return;
      if (!silent) {
        const hasInitialBusiness = Boolean(peekCachedCurrentBusiness()?.business);
        if (!hasInitialBusiness) {
          setIsLoading(true);
        }
        if (!peekCachedWarehouses() || !peekCachedStockOverview()) {
          setIsSummaryLoading(true);
        }
        setError(null);
        setWarehouseSummaryError(null);
        setStockOverviewError(null);
      }

      try {
        const result = await getCurrentBusiness();

        if (!result?.hasBusiness || !result.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }

        const role = (result.business.role || '').toUpperCase();
        if (role === 'EMPLOYEE') {
          navigate(getRoleHomeRoute(role), { replace: true });
          return;
        }

        if (role !== 'OWNER' && role !== 'ADMIN') {
          if (!silent) {
            setError('Insufficient permissions for workspace overview.');
          }
          setIsLoading(false);
          setIsSummaryLoading(false);
          return;
        }

        if (role === 'OWNER' && !silent) {
          setShowSetupNotice(consumeOwnerDashboardNotice(user.id));
        }

        // Priority stage 1: show the top Business Identity Card immediately
        setBusiness(result.business);
        setBillingSummary(result.billingSummary ?? null);
        setIsLoading(false);

        // Priority stage 2: load warehouse counts and commodity stock for the overview.
        const [warehouseResult, overviewResult] = await Promise.allSettled([
          getWarehouses(),
          getStockOverview(),
        ]);
        if (warehouseResult.status === 'fulfilled') {
          setWarehouses(warehouseResult.value.warehouses || []);
          setWarehouseSummaryError(null);
        } else if (!silent) {
          console.warn('[Workspace] Could not load warehouse summary:', warehouseResult.reason);
          setWarehouseSummaryError(
            warehouseResult.reason instanceof Error
              ? warehouseResult.reason.message
              : t.workspace.warehouseSummaryError
          );
        }

        if (overviewResult.status === 'fulfilled') {
          setStockOverview(overviewResult.value);
          setStockOverviewError(null);
        } else if (!silent) {
          console.error('[Workspace] Could not load stock overview:', overviewResult.reason);
          setStockOverviewError(
            overviewResult.reason instanceof Error
              ? overviewResult.reason.message
              : t.workspace.stockOverviewError
          );
        }
        setIsSummaryLoading(false);
      } catch (err) {
        if (!silent) {
          console.error('[Workspace] Error loading business info:', err);
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load business identity from API.'
          );
          setIsLoading(false);
          setIsSummaryLoading(false);
        }
      }
    },
    [navigate, t.workspace.stockOverviewError, t.workspace.warehouseSummaryError, user?.id]
  );

  useEffect(() => {
    void loadBusinessData(false);
  }, [loadBusinessData]);

  useQueryTagSync(
    ['business', 'warehouses', 'stock:overview'],
    () => loadBusinessData(true),
    { enabled: Boolean(user?.id && business), pollIntervalMs: 20_000 }
  );

  const totalWarehouses = warehouses.length;
  const activeWarehouses = warehouses.filter(
    (w) => (w.status || '').toUpperCase() === 'ACTIVE'
  ).length;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      {isLoading ? (
        <OwnerDashboardSkeleton />
      ) : error ? (
        <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-8 shadow-xs">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm text-red-800 dark:text-red-200">
                {t.onboarding.errorTitle}
              </p>
              <p className="mt-1">{error}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Business Identity Card */}
          <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200 space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] tracking-tight flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl border border-[#15548A]/15 bg-[#15548A]/[0.08] text-[#15548A] shadow-2xs dark:border-[#323843] dark:bg-[#232730] dark:text-[#F4C452]">
                    <Building2 className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.1]" />
                  </span>
                  <span>{business?.name}</span>
                </h1>
                <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {t.workspace.welcomePrefix}{' '}
                  <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                    {user?.user_metadata?.full_name || user?.email}
                  </span>{' '}
                  — {t.workspace.shellTitle}
                </p>
              </div>

              {(billingSummary || business?.accountStatus) && (
                <button
                  type="button"
                  onClick={() => setBillingModalOpen(true)}
                  className="inline-flex self-start items-center gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 text-left text-xs transition-colors hover:border-[#15548A]/35 hover:bg-white dark:border-[#2A2F38] dark:bg-[#13161B] dark:hover:border-[#4B5563] dark:hover:bg-[#1E2229]"
                >
                  <CreditCard className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#F4C452]" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                      {billingSummary?.planName || 'Plan & Billing'}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${getBillingStatusTone(
                          billingSummary?.status || business?.accountStatus
                        )}`}
                      >
                        {billingSummary?.status || business?.accountStatus || 'ACTIVE'}
                      </span>
                      <span className="text-[11px] font-semibold text-[#15548A] dark:text-[#F4C452]">
                        View details
                      </span>
                    </div>
                  </div>
                </button>
              )}
            </div>

          </div>

          <OwnerBillingModal
            isOpen={billingModalOpen}
            onClose={() => setBillingModalOpen(false)}
          />

          {isSummaryLoading ? (
            <DashboardStockOverviewSkeleton />
          ) : (
            <>
              {/* Warehouses Summary Card */}
              <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6 transition-colors duration-200">
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 text-base font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    <div className="p-2 rounded-lg bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
                      <WarehouseIcon className="w-5 h-5" />
                    </div>
                    <span>{t.workspace.warehouseSummaryTitle}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                    {t.workspace.warehouseSummaryDesc}
                  </p>

                  <div className="flex flex-wrap items-center gap-6 pt-2">
                    <div>
                      <span className="text-2xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] block">
                        {totalWarehouses}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                        {t.workspace.totalWarehouses}
                      </span>
                    </div>
                    <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
                    <div>
                      <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 block">
                        {activeWarehouses}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                        {t.workspace.activeWarehouses}
                      </span>
                    </div>
                    {stockOverview && (
                      <>
                        <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
                        <div>
                          <span className="text-2xl font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB] block">
                            {formatStockTonnes(stockOverview.totals.totalStockKg)}
                          </span>
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                            {t.warehouses.totalStoredLabel}
                          </span>
                        </div>
                      </>
                    )}
                    {stockOverview && stockOverview.totals.totalEmptyCapacityKg !== null && (
                      <>
                        <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
                        <div>
                          <span className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-[#D4A039] block">
                            {formatStockTonnes(stockOverview.totals.totalEmptyCapacityKg)}
                          </span>
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                            {t.warehouses.totalEmptyLabel}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <Link
                  to={ROUTES.OWNER.WAREHOUSES}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-sm shadow-xs transition-all shrink-0 group"
                >
                  <span>{t.workspace.manageWarehouses}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </Link>
              </div>

              {warehouseSummaryError && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {t.workspace.warehouseSummaryError} {warehouseSummaryError}
                </p>
              )}
              {stockOverview ? (
                <CommodityStockOverview commodities={stockOverview.commoditySummary} />
              ) : stockOverviewError ? (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
                  {t.workspace.stockOverviewError} {stockOverviewError}
                </p>
              ) : null}
            </>
          )}

          {showSetupNotice && (
            <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-[#258DB1] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-sm text-[#15548A] dark:text-[#E5E7EB]">
                  {t.workspace.setupComplete}
                </p>
                <p className="leading-relaxed">{t.workspace.setupNotice}</p>
              </div>
            </div>
          )}
        </div>
      )}
    </WorkspaceLayout>
  );
};
