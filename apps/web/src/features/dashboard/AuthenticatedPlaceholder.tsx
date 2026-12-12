import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ShieldCheck,
  Building2,
  Factory,
  TrendingUp,
  Layers,
  Globe,
  Crown,
  Sparkles,
  AlertTriangle,
  Warehouse as WarehouseIcon,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { WarehouseStockDonut } from '../../components/WarehouseStockDonut';
import {
  OwnerDashboardSkeleton,
  WarehouseSummarySectionSkeleton,
} from '../../components/ShimmerSkeletons';
import {
  getCurrentBusiness,
  getStockOverview,
  getWarehouses,
  BusinessData,
  StockOverviewResponse,
  Warehouse,
} from '../../lib/api';
import { formatStockKg } from '../employees/useEmployeeWorkspace';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';

export const AuthenticatedPlaceholder: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [isSummaryLoading, setIsSummaryLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockOverview, setStockOverview] = useState<StockOverviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setIsSummaryLoading(true);
    setBusiness(null);
    setWarehouses([]);
    setStockOverview(null);
    setError(null);

    async function loadBusinessData() {
      if (!user?.id) return;
      try {
        const result = await getCurrentBusiness();
        if (!isMounted) return;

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
          setError('Insufficient permissions for workspace overview.');
          setIsLoading(false);
          setIsSummaryLoading(false);
          return;
        }

        // Priority stage 1: show the top Business Identity Card immediately
        setBusiness(result.business);
        setIsLoading(false);

        // Priority stage 2: populate lower Warehouse Summary & Stock Capacity cards
        try {
          const [warehouseRes, overviewRes] = await Promise.all([
            getWarehouses(),
            getStockOverview().catch(() => null),
          ]);
          if (isMounted) {
            setWarehouses(warehouseRes.warehouses || []);
            setStockOverview(overviewRes);
          }
        } catch (whErr) {
          console.warn('[Workspace] Could not load warehouse summary:', whErr);
        } finally {
          if (isMounted) {
            setIsSummaryLoading(false);
          }
        }
      } catch (err) {
        if (!isMounted) return;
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

    loadBusinessData();

    return () => {
      isMounted = false;
    };
  }, [navigate, user?.id]);

  const getBusinessTypeIcon = (type?: string) => {
    switch (type) {
      case 'DAL_MILL':
        return <Factory className="w-5 h-5 text-[#15548A] dark:text-[#38BDF8]" />;
      case 'TRADING':
        return <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />;
      case 'BOTH':
      default:
        return <Layers className="w-5 h-5 text-[#F4B51B]" />;
    }
  };

  const getBusinessTypeLabel = (type?: string) => {
    switch (type) {
      case 'DAL_MILL':
        return t.onboarding.types.dalMill;
      case 'TRADING':
        return t.onboarding.types.trading;
      case 'BOTH':
      default:
        return t.onboarding.types.both;
    }
  };

  const getLanguageLabel = (lang?: string) => {
    if (lang === 'hi') return t.language.hi;
    if (lang === 'mr') return t.language.mr;
    return t.language.en;
  };

  const totalWarehouses = warehouses.length;
  const activeWarehouses = warehouses.filter(
    (w) => (w.status || '').toUpperCase() === 'ACTIVE'
  ).length;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      {isLoading ? (
        <OwnerDashboardSkeleton />
      ) : error ? (
        <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 shadow-xs">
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
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200 space-y-6">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                  <Crown className="w-3.5 h-3.5 text-[#F4B51B]" />
                  <span>{business?.role || t.workspace.ownerBadge}</span>
                </div>

                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{t.workspace.statusActive}</span>
                </div>

                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-[#15548A] dark:text-[#38BDF8] border border-blue-200 dark:border-blue-900/50">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#258DB1]" />
                  <span>Tenant Isolated</span>
                </div>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-3">
                <Building2 className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span>{business?.name}</span>
              </h1>
              <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                {t.workspace.welcomePrefix}{' '}
                <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                  {user?.user_metadata?.full_name || user?.email}
                </span>{' '}
                — {t.workspace.shellTitle}
              </p>
            </div>

            {/* Core Business Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  {getBusinessTypeIcon(business?.businessType)}
                  <span>{t.workspace.businessType}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {getBusinessTypeLabel(business?.businessType)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  <Globe className="w-5 h-5 text-[#258DB1]" />
                  <span>{t.workspace.defaultLanguage}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {getLanguageLabel(business?.defaultLanguage)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  <Crown className="w-5 h-5 text-[#F4B51B]" />
                  <span>{t.workspace.role}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {business?.role || 'OWNER'}
                </p>
              </div>
            </div>
          </div>

          {isSummaryLoading ? (
            <WarehouseSummarySectionSkeleton />
          ) : (
            <>
              {/* Warehouses Summary Card */}
              <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6 transition-colors duration-200">
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    <div className="p-2 rounded-lg bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                      <WarehouseIcon className="w-5 h-5" />
                    </div>
                    <span>{t.workspace.warehouseSummaryTitle}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.workspace.warehouseSummaryDesc}
                  </p>

                  <div className="flex flex-wrap items-center gap-6 pt-2">
                    <div>
                      <span className="text-2xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] block">
                        {totalWarehouses}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                        {t.workspace.totalWarehouses}
                      </span>
                    </div>
                    <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
                    <div>
                      <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 block">
                        {activeWarehouses}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                        {t.workspace.activeWarehouses}
                      </span>
                    </div>
                    {stockOverview && (
                      <>
                        <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
                        <div>
                          <span className="text-2xl font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8] block">
                            {formatStockKg(stockOverview.totals.totalStockKg)}
                          </span>
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                            {t.warehouses.totalStoredLabel}
                          </span>
                        </div>
                      </>
                    )}
                    {stockOverview && stockOverview.totals.totalEmptyCapacityKg !== null && (
                      <>
                        <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
                        <div>
                          <span className="text-2xl font-extrabold tabular-nums text-amber-700 dark:text-[#F4B51B] block">
                            {formatStockKg(stockOverview.totals.totalEmptyCapacityKg)}
                          </span>
                          <span className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                            {t.warehouses.totalEmptyLabel}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <Link
                  to={ROUTES.OWNER.WAREHOUSES}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-sm shadow-xs transition-all shrink-0 group"
                >
                  <span>{t.workspace.manageWarehouses}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </Link>
              </div>

              {/* Warehouse-wise Stock & Capacity Cards */}
              {stockOverview && stockOverview.warehouseSummary.length > 0 && (
                <section className="space-y-4">
                  <div>
                    <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.warehouses.dashboardCapacityTitle}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                      {t.warehouses.dashboardCapacitySubtitle}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-4">
                    {stockOverview.warehouseSummary.map((wh) => (
                      <div
                        key={wh.id}
                        className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                              {wh.warehouseCode}
                            </span>
                            <h3 className="mt-1.5 text-base font-bold text-[#202B36] dark:text-[#F3F4F6] truncate">
                              {wh.name}
                            </h3>
                          </div>

                          {wh.totalCapacityKg === null && (
                            <div className="text-right shrink-0">
                              <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2] block">
                                {t.warehouses.storedLabel}
                              </span>
                              <span className="text-sm font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                                {formatStockKg(wh.totalStockKg)}
                              </span>
                            </div>
                          )}
                        </div>

                        <WarehouseStockDonut
                          storedKg={wh.totalStockKg}
                          totalCapacityKg={wh.totalCapacityKg}
                          size="sm"
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {/* Scope Notice */}
          <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-[#258DB1] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-sm text-[#15548A] dark:text-[#38BDF8]">
                {t.workspace.setupComplete}
              </p>
              <p className="leading-relaxed">{t.workspace.setupNotice}</p>
            </div>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
};
