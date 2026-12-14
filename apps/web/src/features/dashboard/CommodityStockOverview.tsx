import React, { useMemo, useState } from 'react';
import { Boxes, MapPin, Package } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { CommodityStockSummary } from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';

interface CommodityStockOverviewProps {
  commodities: CommodityStockSummary[];
}

export const CommodityStockOverview: React.FC<CommodityStockOverviewProps> = ({ commodities }) => {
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
  const selectedCommodity = stockedCommodities.find(
    (commodity) => commodity.commodityId === selectedCommodityId
  ) || stockedCommodities[0] || null;
  const warehouseDistribution = selectedCommodity
    ? selectedCommodity.warehouses
      .filter((warehouse) => warehouse.availableQuantityKg > 0)
      .sort((a, b) => b.availableQuantityKg - a.availableQuantityKg || a.warehouseName.localeCompare(b.warehouseName))
    : [];
  const maxWarehouseQuantityKg = warehouseDistribution[0]?.availableQuantityKg || 0;

  return (
    <section className="space-y-5 rounded-2xl border border-[#E5E9EF] bg-white p-5 shadow-xs dark:border-[#374151] dark:bg-[#1F2937] sm:p-7">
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
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="min-w-0 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-4 dark:border-[#374151] dark:bg-[#182334] sm:p-5">
            <header className="mb-4">
              <h3 className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.workspace.commodityQuantityChartTitle}
              </h3>
              <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                {t.workspace.commodityQuantityChartHint}
              </p>
            </header>
            <ul className="max-h-[15rem] space-y-1 overflow-y-auto pr-1">
              {stockedCommodities.map((commodity) => {
                const isSelected = commodity.commodityId === selectedCommodity?.commodityId;
                const barWidth = (commodity.totalQuantityKg / maxCommodityQuantityKg) * 100;
                const stockShare = totalQuantityKg > 0
                  ? (commodity.totalQuantityKg / totalQuantityKg) * 100
                  : 0;

                return (
                  <li key={commodity.commodityId}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${commodity.name}: ${formatStockTonnes(commodity.totalQuantityKg)}, ${stockShare}%`}
                      onClick={() => setSelectedCommodityId(commodity.commodityId)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#258DB1] ${
                        isSelected
                          ? 'border-[#15548A]/30 bg-white shadow-xs dark:border-[#38BDF8]/40 dark:bg-[#1F2937]'
                          : 'border-transparent hover:border-[#D7DEE7] hover:bg-white dark:hover:border-[#374151] dark:hover:bg-[#1F2937]'
                      }`}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                          {commodity.name}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-sm font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                            {formatStockTonnes(commodity.totalQuantityKg)}
                          </span>
                          <span className="block text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
                            {stockShare.toFixed(1)}% {t.workspace.stockShareLabel}
                          </span>
                        </span>
                      </span>
                      <span className="mt-2 block h-2 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#374151]">
                        <span
                          className={`block h-full rounded-full transition-[width] duration-300 ${
                            isSelected ? 'bg-[#15548A] dark:bg-[#38BDF8]' : 'bg-[#258DB1]/65'
                          }`}
                          style={{ width: `${Math.max(1, barWidth)}%` }}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section
            aria-live="polite"
            className="min-w-0 rounded-xl border border-[#E5E9EF] bg-white p-4 dark:border-[#374151] dark:bg-[#1F2937] sm:p-5"
          >
            {selectedCommodity && (
              <>
                <header className="border-b border-[#E5E9EF] pb-4 dark:border-[#374151]">
                  <div className="flex items-start gap-2">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#258DB1]" />
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                        {selectedCommodity.name}
                      </h3>
                      <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                        {t.workspace.warehouseDistributionTitle}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-2xl font-extrabold tabular-nums text-[#15548A] dark:text-[#38BDF8]">
                    {formatStockTonnes(selectedCommodity.totalQuantityKg)}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                    {t.workspace.totalAvailableQuantity}
                  </p>
                </header>

                {warehouseDistribution.length === 0 ? (
                  <p className="py-6 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.workspace.noWarehouseDistribution}
                  </p>
                ) : (
                  <ul className="mt-4 max-h-[22rem] space-y-4 overflow-y-auto pr-1">
                    {warehouseDistribution.map((warehouse) => {
                      const share = (warehouse.availableQuantityKg / selectedCommodity.totalQuantityKg) * 100;
                      const barWidth = (warehouse.availableQuantityKg / maxWarehouseQuantityKg) * 100;
                      return (
                        <li key={warehouse.warehouseId}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                                {warehouse.warehouseName}
                              </p>
                              <p className="mt-0.5 text-[11px] font-mono text-[#64748B] dark:text-[#AAB5C2]">
                                {warehouse.warehouseCode}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="text-sm font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                                {formatStockTonnes(warehouse.availableQuantityKg)}
                              </p>
                              <p className="text-[11px] tabular-nums text-[#64748B] dark:text-[#AAB5C2]">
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
                              className="block h-full rounded-full bg-[#F4B51B] transition-[width] duration-300"
                              style={{ width: `${Math.max(1, barWidth)}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </section>
  );
};
