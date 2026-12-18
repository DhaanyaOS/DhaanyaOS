import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Package,
  ShieldAlert,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { OwnerWarehouseDetailSkeleton } from '../../components/ShimmerSkeletons';
import { ScopedStockHistorySection } from '../stock/ScopedStockHistorySection';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { getStockLevelColors } from '../../lib/colorPalette';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import {
  BusinessCommodity,
  BusinessData,
  CommodityStockSummary,
  Warehouse,
  getCommodities,
  getCurrentBusiness,
  getStockOverview,
  getWarehouses,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  peekCachedStockOverview,
  peekCachedWarehouses,
} from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';

export const OwnerCommodityDetailsPage: React.FC = () => {
  const { commodityId } = useParams<{ commodityId: string }>();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t, language } = useTranslation();
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedCommodity = commodityId
    ? peekCachedCommodities('')?.commodities.find((item) => item.id === commodityId) || null
    : null;
  const cachedOverview = peekCachedStockOverview();
  const cachedCommodityStock =
    commodityId && cachedOverview
      ? cachedOverview.commoditySummary.find((c) => c.commodityId === commodityId) || null
      : null;
  const cachedWarehouses = peekCachedWarehouses()?.warehouses || [];

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [commodity, setCommodity] = useState<BusinessCommodity | null>(cachedCommodity);
  const [commodityStock, setCommodityStock] =
    useState<CommodityStockSummary | null>(cachedCommodityStock);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehouses);
  const [isLoadingDetails, setIsLoadingDetails] = useState(!(cachedBusiness && cachedCommodity));
  const [pageError, setPageError] = useState<string | null>(null);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (!commodityId) {
        if (!silent) {
          setPageError(t.commodities.notFoundDesc);
          setIsLoadingDetails(false);
        }
        return;
      }

      if (!silent) {
        const hasCached = Boolean(
          peekCachedCurrentBusiness()?.business &&
            peekCachedCommodities('')?.commodities.some((item) => item.id === commodityId)
        );
        if (!hasCached) {
          setIsLoadingDetails(true);
        }
        setPageError(null);
      }
      try {
        const businessResult = await getCurrentBusiness();
        if (!businessResult.hasBusiness || !businessResult.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }
        const role = (businessResult.business.role || '').toUpperCase();
        if (role !== 'OWNER' && role !== 'ADMIN') {
          navigate(getRoleHomeRoute(role), { replace: true });
          return;
        }
        setBusiness(businessResult.business);

        const [commoditiesRes, warehousesRes, stockOverviewRes] = await Promise.all([
          getCommodities(''),
          getWarehouses(),
          getStockOverview().catch(() => null),
        ]);

        const foundCommodity = (commoditiesRes.commodities || []).find(
          (item) => item.id === commodityId
        );
        if (!foundCommodity) {
          if (!silent) {
            setCommodity(null);
            setPageError(t.commodities.notFoundDesc);
          }
          return;
        }

        setCommodity(foundCommodity);
        setWarehouses(warehousesRes.warehouses || []);
        if (stockOverviewRes) {
          const matchingStock =
            stockOverviewRes.commoditySummary.find((c) => c.commodityId === commodityId) || null;
          setCommodityStock(matchingStock);
        }
        setPageError(null);
      } catch (error) {
        if (!silent) {
          setPageError(error instanceof Error ? error.message : t.commodities.notFoundDesc);
        }
      } finally {
        if (!silent) setIsLoadingDetails(false);
      }
    },
    [commodityId, navigate, t.commodities.notFoundDesc]
  );

  useEffect(() => {
    void loadDetails(false);
  }, [loadDetails]);

  useQueryTagSync(
    ['commodities', 'warehouses', 'stock:overview'],
    () => loadDetails(true),
    { enabled: Boolean(commodityId && business), pollIntervalMs: 25_000 }
  );

  const formatDate = (isoString: string) => {
    try {
      return new Intl.DateTimeFormat(
        language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN',
        { day: 'numeric', month: 'short', year: 'numeric' }
      ).format(new Date(isoString));
    } catch {
      return isoString.slice(0, 10);
    }
  };

  const stockedWarehouses = useMemo(() => {
    if (!commodityStock) return [];
    return commodityStock.warehouses
      .filter((wh) => wh.availableQuantityKg > 0)
      .sort(
        (a, b) =>
          b.availableQuantityKg - a.availableQuantityKg ||
          a.warehouseName.localeCompare(b.warehouseName)
      );
  }, [commodityStock]);

  const maxWarehouseStockKg = stockedWarehouses[0]?.availableQuantityKg || 0;

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={ROUTES.OWNER.COMMODITIES}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#15548A] dark:text-[#E5E7EB] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.commodities.backToCommodities}</span>
          </Link>
        </div>

        {isLoadingDetails ? (
          <OwnerWarehouseDetailSkeleton />
        ) : pageError || !commodity ? (
          <div className="bg-white dark:bg-[#181B20] border border-red-200 dark:border-red-900 rounded-2xl p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h1 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                {t.commodities.notFoundTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">
                {pageError || t.commodities.notFoundDesc}
              </p>
            </div>
            <Link
              to={ROUTES.OWNER.COMMODITIES}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] text-white text-xs font-semibold hover:bg-[#10426e]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.commodities.backToCommodities}</span>
            </Link>
          </div>
        ) : (
          <>
            <PageHeader
              icon={<Package className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />}
              title={commodity.name}
              subtitle={t.commodities.historyDescription}
              badge={
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    commodity.isActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      commodity.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {commodity.isActive ? t.commodities.statusActive : t.commodities.statusInactive}
                </span>
              }
            />

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#64748B] dark:text-[#9CA3AF]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#258DB1]" />
                <span>
                  {t.commodities.createdOn}: {formatDate(commodity.createdAt)}
                </span>
              </span>
              {commodityStock && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#15548A] dark:text-[#E5E7EB]">
                  <Package className="w-3.5 h-3.5" />
                  <span>
                    {t.workspace.totalAvailableQuantity}:{' '}
                    {formatStockTonnes(commodityStock.totalQuantityKg)}
                  </span>
                </span>
              )}
            </div>

            {/* Warehouse Distribution Summary for this Commodity */}
            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6">
              <header className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <WarehouseIcon className="h-5 w-5 text-[#15548A] dark:text-[#E5E7EB]" />
                  <h2 className="text-base font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {t.workspace.warehouseDistributionTitle}
                  </h2>
                </div>
                {commodityStock && (
                  <span className="text-sm font-extrabold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                    {formatStockTonnes(commodityStock.totalQuantityKg)}
                  </span>
                )}
              </header>
              {stockedWarehouses.length === 0 ? (
                <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {t.workspace.noWarehouseDistribution}
                </p>
              ) : (
                <div className="space-y-4">
                  {stockedWarehouses.map((wh) => {
                    const share =
                      commodityStock && commodityStock.totalQuantityKg > 0
                        ? (wh.availableQuantityKg / commodityStock.totalQuantityKg) * 100
                        : 0;
                    const barWidth =
                      maxWarehouseStockKg > 0
                        ? (wh.availableQuantityKg / maxWarehouseStockKg) * 100
                        : 0;
                    const levelColors = getStockLevelColors(share, isDark);
                    return (
                      <div key={wh.warehouseId} className="min-w-0">
                        <div className="mb-1.5 flex min-w-0 items-baseline justify-between gap-3 text-sm">
                          <Link
                            to={`${ROUTES.OWNER.WAREHOUSES}/${encodeURIComponent(wh.warehouseId)}`}
                            className="flex min-w-0 items-center gap-2 font-semibold text-[#202B36] hover:text-[#15548A] dark:text-[#ECEEF2] dark:hover:text-white"
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: levelColors.solid }}
                              aria-hidden="true"
                            />
                            <span className="min-w-0 break-words">{wh.warehouseName}</span>
                            {wh.warehouseCode && (
                              <span className="text-xs font-mono text-[#64748B] dark:text-[#9CA3AF]">
                                ({wh.warehouseCode})
                              </span>
                            )}
                          </Link>
                          <span
                            className="shrink-0 font-bold tabular-nums"
                            style={{ color: levelColors.accent }}
                          >
                            {formatStockTonnes(wh.availableQuantityKg)} ({share.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#2A2F38]">
                          <div
                            className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
                            style={{
                              width: `${Math.max(1, barWidth)}%`,
                              backgroundColor: levelColors.solid,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Unified Stock Transaction History */}
            <ScopedStockHistorySection
              lockedCommodityId={commodityId}
              warehouses={warehouses}
              commodities={[commodity]}
              exportFilenamePrefix={`${
                commodity.name
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-+|-+$/g, '') || 'commodity'
              }-stock-history`}
              title={t.warehouseHistory.title}
              description={t.commodities.historyDescription}
            />
          </>
        )}
      </div>
    </WorkspaceLayout>
  );
};
