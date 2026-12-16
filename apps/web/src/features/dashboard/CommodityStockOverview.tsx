import React, { useCallback, useMemo, useState } from 'react';
import { Boxes, Package } from 'lucide-react';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { CommodityStockSummary } from '../../lib/api';
import {
  getStockLevelColors,
  STOCK_LEVEL_BANDS,
} from '../../lib/colorPalette';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';

interface CommodityStockOverviewProps {
  commodities: CommodityStockSummary[];
}

export const CommodityStockOverview: React.FC<CommodityStockOverviewProps> = ({ commodities }) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const [selectedCommodityId, setSelectedCommodityId] = useState<string | null>(null);

  const stockedCommodities = useMemo(
    () => commodities
      .filter((commodity) => commodity.totalQuantityKg > 0)
      .sort((a, b) => b.totalQuantityKg - a.totalQuantityKg || a.name.localeCompare(b.name)),
    [commodities]
  );
  const totalQuantityKg = stockedCommodities.reduce((total, commodity) => total + commodity.totalQuantityKg, 0);
  const maxCommodityQuantityKg = stockedCommodities[0]?.totalQuantityKg || 0;
  const selectedCommodityIndex = stockedCommodities.findIndex(
    (commodity) => commodity.commodityId === selectedCommodityId
  );
  const activeDesktopCommodity =
    (selectedCommodityIndex >= 0 ? stockedCommodities[selectedCommodityIndex] : stockedCommodities[0]) || null;
  const modalCommodity =
    selectedCommodityIndex >= 0 ? stockedCommodities[selectedCommodityIndex] : null;

  const handleCloseModal = useCallback(() => {
    setSelectedCommodityId(null);
  }, []);

  const renderCommodityDistribution = (commodity: CommodityStockSummary) => {
    const commodityPct =
      maxCommodityQuantityKg > 0 ? (commodity.totalQuantityKg / maxCommodityQuantityKg) * 100 : 0;
    const commodityColors = getStockLevelColors(commodityPct, isDark);
    const warehouses = commodity.warehouses
      .filter((warehouse) => warehouse.availableQuantityKg > 0)
      .sort((a, b) => b.availableQuantityKg - a.availableQuantityKg || a.warehouseName.localeCompare(b.warehouseName));
    const maxWhQtyKg = warehouses[0]?.availableQuantityKg || 0;

    return (
      <>
        <header className="border-b border-[#E5E9EF] pb-4 dark:border-[#374151]">
          <div className="grid grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2">
            <Package
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: commodityColors.accent }}
            />
            <h3 className="break-words text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
              {commodity.name}
            </h3>
            <p className="col-span-2 mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.warehouseDistributionTitle}
            </p>
          </div>
          <p
            className="mt-3 text-2xl font-extrabold tabular-nums"
            style={{ color: commodityColors.accent }}
          >
            {formatStockTonnes(commodity.totalQuantityKg)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
            {t.workspace.totalAvailableQuantity}
          </p>
        </header>

        {warehouses.length === 0 ? (
          <p className="py-6 text-sm text-[#64748B] dark:text-[#AAB5C2]">
            {t.workspace.noWarehouseDistribution}
          </p>
        ) : (
          <ul className="dashboard-scrollbar mt-4 max-h-[12.5rem] space-y-4 overflow-y-auto overscroll-contain pr-1.5">
            {warehouses.map((warehouse) => {
              const share = (warehouse.availableQuantityKg / commodity.totalQuantityKg) * 100;
              const barWidth = (warehouse.availableQuantityKg / maxWhQtyKg) * 100;
              const whColors = getStockLevelColors(share, isDark);
              return (
                <li key={warehouse.warehouseId}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundImage: whColors.cssGradient }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{warehouse.warehouseName}</span>
                      </p>
                      <p className="mt-0.5 pl-4.5 text-[11px] font-mono text-[#64748B] dark:text-[#AAB5C2]">
                        {warehouse.warehouseCode}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        className="text-sm font-bold tabular-nums"
                        style={{ color: whColors.accent }}
                      >
                        {formatStockTonnes(warehouse.availableQuantityKg)}
                      </p>
                      <p
                        className="text-[11px] font-semibold tabular-nums"
                        style={{ color: whColors.accent }}
                      >
                        {share.toFixed(1)}%
                      </p>
                    </div>
                  </div>
                  <div
                    className="mt-2 h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#374151]"
                    role="img"
                    aria-label={`${warehouse.warehouseName}: ${share.toFixed(1)}%`}
                  >
                    <span
                      className="block h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${Math.max(1, barWidth)}%`,
                        backgroundImage: whColors.cssGradient,
                      }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  };

  return (
    <section className="space-y-5 rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-[#15548A]/10 p-2 text-[#15548A] dark:bg-[#258DB1]/20 dark:text-[#38BDF8]">
              <Boxes className="h-5 w-5" />
            </span>
            <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
              {t.workspace.commodityStockTitle}
            </h2>
          </div>
          <p className="mt-2 text-sm text-[#64748B] dark:text-[#AAB5C2]">
            {t.workspace.commodityStockDescription}
          </p>
        </div>
        {stockedCommodities.length > 0 && (
          <div className="rounded-lg bg-[#F7F8F7] px-3 py-2 text-right dark:bg-[#182334]">
            <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.totalAvailableQuantity}
            </p>
            <p className="mt-1 text-lg font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
              {formatStockTonnes(totalQuantityKg)}
            </p>
          </div>
        )}
      </header>

      {stockedCommodities.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-[#D7DEE7] bg-[#F7F8F7] px-5 py-10 text-center dark:border-[#374151] dark:bg-[#182334]">
          <Package className="h-8 w-8 text-[#64748B] dark:text-[#AAB5C2]" />
          <p className="mt-3 text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
            {t.workspace.noCommoditiesInStock}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3.5 py-2.5 dark:border-[#374151] dark:bg-[#182334]">
            {STOCK_LEVEL_BANDS.map((band) => {
              const palette = isDark ? band.dark : band.light;
              return (
                <span
                  key={band.key}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#202B36] shadow-2xs ring-1 ring-[#E5E9EF] dark:bg-[#1F2937] dark:text-[#F3F4F6] dark:ring-[#374151]"
                >
                  <span
                    className="h-2.5 w-5 shrink-0 rounded-full"
                    style={{ backgroundImage: palette.cssGradient }}
                    aria-hidden="true"
                  />
                  <span>{t.workspace.stockLevelLegend[band.key]}</span>
                </span>
              );
            })}
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="min-w-0 flex flex-col rounded-xl border border-[#D7DEE7] bg-[#F7F8F7] p-4 dark:border-[#4B5563] dark:bg-[#182334] sm:p-5">
            <header className="mb-3.5 shrink-0">
              <h3 className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.workspace.commodityQuantityChartTitle}
              </h3>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                {t.workspace.commodityQuantityChartHint}
              </p>
            </header>
            <ul className="dashboard-scrollbar max-h-[14.75rem] lg:flex-1 lg:min-h-[14.75rem] lg:max-h-[17.75rem] space-y-2 overflow-y-auto overscroll-contain p-0.5 pr-1.5">
              {stockedCommodities.map((commodity) => {
                const isSelected = commodity.commodityId === activeDesktopCommodity?.commodityId;
                const barWidth = (commodity.totalQuantityKg / maxCommodityQuantityKg) * 100;
                const levelColors = getStockLevelColors(barWidth, isDark);

                return (
                  <li key={commodity.commodityId}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${commodity.name}: ${formatStockTonnes(commodity.totalQuantityKg)}`}
                      onClick={() => setSelectedCommodityId(commodity.commodityId)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#258DB1] ${
                        isSelected
                          ? 'bg-white shadow-sm dark:bg-[#1F2937]'
                          : 'border-[#E5E9EF] hover:border-[#D7DEE7] hover:bg-white dark:border-[#374151] dark:hover:border-[#4B5563] dark:hover:bg-[#1F2937]'
                      }`}
                      style={
                        isSelected
                          ? {
                              borderColor: levelColors.accent,
                              boxShadow: `0 1px 2px rgba(15, 23, 42, 0.05), 0 0 0 1px ${levelColors.softBg}`,
                            }
                          : undefined
                      }
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundImage: levelColors.cssGradient }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 truncate text-base font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                            {commodity.name}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span
                            className="block text-xl leading-7 font-bold tabular-nums"
                            style={{ color: levelColors.accent }}
                          >
                            {formatStockTonnes(commodity.totalQuantityKg)}
                          </span>
                        </span>
                      </span>
                      <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#374151]">
                        <span
                          className="block h-full rounded-full transition-[width,opacity] duration-300"
                          style={{
                            width: `${Math.max(1, barWidth)}%`,
                            backgroundImage: levelColors.cssGradient,
                            opacity: isSelected ? 1 : 0.88,
                          }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Right Warehouse Distribution Panel (Desktop lg+ only; <lg uses FloatingDetailModal) */}
          <section
            aria-live="polite"
            className="hidden lg:block min-w-0 rounded-xl border border-[#D7DEE7] bg-white p-4 dark:border-[#4B5563] dark:bg-[#1F2937] sm:p-5"
          >
            {activeDesktopCommodity && renderCommodityDistribution(activeDesktopCommodity)}
          </section>
          </div>

          <FloatingDetailModal
            isOpen={Boolean(modalCommodity)}
            title={t.workspace.warehouseDistributionTitle}
            closeLabel={t.workspace.closeMenu}
            onClose={handleCloseModal}
          >
            {modalCommodity && (
              <div className="p-4 sm:p-5">
                {renderCommodityDistribution(modalCommodity)}
              </div>
            )}
          </FloatingDetailModal>
        </>
      )}
    </section>
  );
};
