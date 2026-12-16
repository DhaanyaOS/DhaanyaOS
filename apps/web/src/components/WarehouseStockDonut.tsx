import React, { useId } from 'react';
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
  const rawGradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gradientId = `stock-arc-${rawGradientId}`;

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
          ? 'p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] flex items-center gap-4'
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
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              {levelColors.stops.map((stopColor, idx) => (
                <stop
                  key={`${stopColor}-${idx}`}
                  offset={`${(idx / (levelColors.stops.length - 1)) * 100}%`}
                  stopColor={stopColor}
                />
              ))}
            </linearGradient>
          </defs>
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
          {/* Stored stock arc colored by condition (red low -> logo gradients -> green full/over-full) */}
          {clampedPct > 0 && (
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              className="transition-all duration-300"
              stroke={`url(#${gradientId})`}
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
            <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-[#AAB5C2]">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundImage: levelColors.cssGradient }}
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
            <span className="inline-flex items-center gap-1.5 text-[#64748B] dark:text-[#AAB5C2]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F4B51B] shrink-0" />
              <span>{t.warehouses.emptyLabel}</span>
            </span>
            <span className="font-bold tabular-nums text-amber-700 dark:text-[#F4B51B] truncate">
              {formatStockTonnes(emptyKg)}
            </span>
          </div>

          <div className="pt-1 border-t border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.warehouses.totalCapacityLabel}
            </span>
            <span className="text-[11px] font-bold tabular-nums text-[#202B36] dark:text-[#F3F4F6] truncate">
              {formatStockTonnes(effectiveCapacityKg)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
