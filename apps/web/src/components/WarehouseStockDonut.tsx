import React from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { useTranslation } from '../i18n/LanguageContext';
import { getStockLevelColors } from '../lib/colorPalette';
import { formatStockTonnes } from '../features/employees/useEmployeeWorkspace';

const DEFAULT_EMPTY_CAPACITY_KG = 1000; // 1.000 T default when capacity is not set and stock is 0

export interface EffectiveWarehouseCapacity {
  hasExplicitCapacity: boolean;
  storedKg: number;
  totalCapacityKg: number;
  emptyCapacityKg: number;
  occupiedPercentage: number;
}

/**
 * Resolves effective storage capacity for display:
 * uses explicit capacity when set, otherwise dynamically mirrors current stock
 * (100% full) or defaults to 1.000 T (0%) when empty.
 */
export function resolveEffectiveWarehouseCapacity(
  storedKg: number,
  configuredCapacityKg: number | null | undefined
): EffectiveWarehouseCapacity {
  const safeStored = Math.max(0, Number.isFinite(storedKg) ? storedKg : 0);
  if (
    configuredCapacityKg !== null &&
    configuredCapacityKg !== undefined &&
    configuredCapacityKg > 0
  ) {
    const emptyCapacityKg = Math.max(
      0,
      Math.round((configuredCapacityKg - safeStored) * 1000) / 1000
    );
    return {
      hasExplicitCapacity: true,
      storedKg: safeStored,
      totalCapacityKg: configuredCapacityKg,
      emptyCapacityKg,
      occupiedPercentage: (safeStored / configuredCapacityKg) * 100,
    };
  }

  const hasStock = safeStored > 0;
  const dynamicCapacityKg = hasStock ? safeStored : DEFAULT_EMPTY_CAPACITY_KG;
  return {
    hasExplicitCapacity: false,
    storedKg: safeStored,
    totalCapacityKg: dynamicCapacityKg,
    emptyCapacityKg: hasStock ? 0 : DEFAULT_EMPTY_CAPACITY_KG,
    occupiedPercentage: hasStock ? 100 : 0,
  };
}

/**
 * Aggregates overall storage capacity across a list of warehouses:
 * explicit capacities add both totalCapacityKg and emptyCapacityKg, while
 * unconfigured (blank-capacity) warehouses contribute their effective stored stock
 * to totalCapacityKg (0 empty space) so Total Capacity matches stored + empty space.
 */
export function resolveAggregateWarehouseCapacity(
  warehouses: Array<{
    totalStockKg: number;
    totalCapacityKg: number | null | undefined;
    emptyCapacityKg?: number | null | undefined;
  }>,
  fallbackTotals?: {
    totalCapacityKg?: number | null;
    totalEmptyCapacityKg?: number | null;
  }
): {
  totalCapacityKg: number | null;
  totalEmptyCapacityKg: number | null;
} {
  if (warehouses.length === 0) {
    return {
      totalCapacityKg: fallbackTotals?.totalCapacityKg ?? null,
      totalEmptyCapacityKg: fallbackTotals?.totalEmptyCapacityKg ?? null,
    };
  }

  let totalCapacityKg = 0;
  let totalEmptyCapacityKg = 0;
  let hasAnyExplicitCapacity = false;
  let hasAnyEffectiveCapacity = false;

  for (const wh of warehouses) {
    const storedKg = Math.max(0, Number.isFinite(wh.totalStockKg) ? wh.totalStockKg : 0);
    if (wh.totalCapacityKg !== null && wh.totalCapacityKg !== undefined && wh.totalCapacityKg > 0) {
      hasAnyExplicitCapacity = true;
      hasAnyEffectiveCapacity = true;
      const emptyKg =
        wh.emptyCapacityKg !== null && wh.emptyCapacityKg !== undefined
          ? Math.max(0, wh.emptyCapacityKg)
          : Math.max(0, wh.totalCapacityKg - storedKg);
      totalCapacityKg += wh.totalCapacityKg;
      totalEmptyCapacityKg += emptyKg;
    } else if (storedKg > 0) {
      hasAnyEffectiveCapacity = true;
      totalCapacityKg += storedKg;
    }
  }

  return {
    totalCapacityKg: hasAnyEffectiveCapacity ? Math.round(totalCapacityKg * 1000) / 1000 : null,
    totalEmptyCapacityKg: hasAnyExplicitCapacity
      ? Math.round(totalEmptyCapacityKg * 1000) / 1000
      : null,
  };
}

interface WarehouseStockDonutProps {
  storedKg: number;
  totalCapacityKg: number | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  showStatistics?: boolean;
}

/**
 * DhaanyaOS-themed donut chart showing stored percentage in its hollow center
 * along with stored, empty, and total capacity figures.
 */
export const WarehouseStockDonut: React.FC<WarehouseStockDonutProps> = ({
  storedKg,
  totalCapacityKg,
  size = 'md',
  showStatistics = true,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();

  const effective = resolveEffectiveWarehouseCapacity(storedKg, totalCapacityKg);
  const safeStored = effective.storedKg;
  const effectiveCapacityKg = effective.totalCapacityKg;
  const emptyKg = effective.emptyCapacityKg;
  const rawPct = effective.occupiedPercentage;
  const clampedPct = Math.min(100, Math.max(0, rawPct));
  const roundedPct = Math.round(rawPct * 10) / 10;
  const displayPct = Number.isInteger(roundedPct) ? `${roundedPct}%` : `${roundedPct.toFixed(1)}%`;
  const levelColors = getStockLevelColors(rawPct, isDark);

  const svgSize = size === 'sm' ? 88 : size === 'lg' ? 144 : 104;
  const strokeWidth = size === 'sm' ? 11 : size === 'lg' ? 14 : 12;
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const storedLength = (clampedPct / 100) * circumference;

  return (
    <div
      className={
        showStatistics
          ? 'p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] flex items-center gap-4'
          : 'flex items-center justify-center'
      }
    >
      <div className="relative shrink-0 flex items-center justify-center" style={{ width: svgSize, height: svgSize }}>
        <svg
          width={svgSize}
          height={svgSize}
          viewBox="0 0 100 100"
          role="img"
          aria-label={`${t.warehouses.capacityTitle}: ${displayPct}`}
        >
          {/* Empty capacity ring in subtle DhaanyaOS golden yellow */}
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="#F4B51B"
            strokeOpacity={0.22}
            strokeWidth={strokeWidth}
          />
          {/* Stored stock arc colored by condition (red low -> logo colors -> green full/over-full) */}
          {clampedPct > 0 && (
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              className="transition-all duration-300"
              stroke={levelColors.solid}
              strokeWidth={strokeWidth}
              strokeLinecap={clampedPct >= 99.5 ? 'butt' : 'round'}
              strokeDasharray={`${storedLength} ${circumference}`}
              transform="rotate(-90 50 50)"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span
            className={`${
              size === 'sm' ? 'text-sm' : size === 'lg' ? 'text-lg' : 'text-base'
            } font-extrabold tabular-nums leading-none`}
            style={{ color: levelColors.accent }}
          >
            {displayPct}
          </span>
        </div>
      </div>

      {showStatistics && (
        <div className="flex-1 min-w-0 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-[#9CA3AF]">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: levelColors.solid }}
              />
              <span>{t.warehouses.storedLabel}</span>
            </span>
            <span
              className="font-bold tabular-nums truncate"
              style={{ color: levelColors.accent }}
            >
              {formatStockTonnes(safeStored)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-[#9CA3AF]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F4B51B] shrink-0" />
              <span>{t.warehouses.emptyLabel}</span>
            </span>
            <span className="font-bold tabular-nums text-amber-700 dark:text-[#D4A039] truncate">
              {formatStockTonnes(emptyKg)}
            </span>
          </div>

          <div className="pt-1 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
              {t.warehouses.totalCapacityLabel}
            </span>
            <span className="text-[11px] font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2] truncate">
              {formatStockTonnes(effectiveCapacityKg)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
