export type StockLevelKey = 'low' | 'building' | 'steady' | 'high' | 'full';

export interface StockLevelColors {
  accent: string;
  solid: string;
  softBg: string;
}

export interface StockLevelBand {
  key: StockLevelKey;
  rangeLabel: string;
  light: StockLevelColors;
  dark: StockLevelColors;
}

/**
 * Core brand tokens extracted directly from public/brand/dhaanyaos-logo.png.
 */
export const DHAANYA_LOGO_COLORS = {
  growthNavy: '#15548A',
  deepArrowShadow: '#0E3B63',
  ceruleanWave: '#258DB1',
  skyHighlight: '#38BDF8',
  grainGold: '#F4B51B',
  harvestAmber: '#D98218',
  burntTerracotta: '#C85A17',
  sageArcTeal: '#3B9A9C',
} as const;

/**
 * Condition-driven solid color bands for stock graphs and warehouse capacity visualizations:
 * - Low (<25%): Semantic Red alert
 * - In-between (25%-<95%): 3 progressive solid colors from the DhaanyaOS logo
 *   (Harvest Amber, Cerulean Wave, Growth Navy / Sky)
 * - Full / Over-full (>=95%, including >=100%): Semantic Mandi Green
 */
export const STOCK_LEVEL_BANDS: readonly StockLevelBand[] = [
  {
    key: 'low',
    rangeLabel: '<25%',
    light: {
      accent: '#DC2626',
      solid: '#DC2626',
      softBg: 'rgba(220, 38, 38, 0.12)',
    },
    dark: {
      accent: '#D96B73',
      solid: '#C84B55',
      softBg: 'rgba(200, 75, 85, 0.14)',
    },
  },
  {
    key: 'building',
    rangeLabel: '25–49%',
    light: {
      accent: '#B45309',
      solid: '#D98218',
      softBg: 'rgba(217, 130, 24, 0.14)',
    },
    dark: {
      accent: '#D49B4B',
      solid: '#C68832',
      softBg: 'rgba(198, 136, 50, 0.14)',
    },
  },
  {
    key: 'steady',
    rangeLabel: '50–74%',
    light: {
      accent: '#137A9C',
      solid: '#258DB1',
      softBg: 'rgba(37, 141, 177, 0.13)',
    },
    dark: {
      accent: '#5CA7B8',
      solid: '#38899C',
      softBg: 'rgba(56, 137, 156, 0.14)',
    },
  },
  {
    key: 'high',
    rangeLabel: '75–94%',
    light: {
      accent: '#15548A',
      solid: '#15548A',
      softBg: 'rgba(21, 84, 138, 0.12)',
    },
    dark: {
      accent: '#6BA3D6',
      solid: '#3D7AB3',
      softBg: 'rgba(61, 122, 179, 0.14)',
    },
  },
  {
    key: 'full',
    rangeLabel: '95%+',
    light: {
      accent: '#15803D',
      solid: '#16A34A',
      softBg: 'rgba(21, 128, 61, 0.12)',
    },
    dark: {
      accent: '#5CB082',
      solid: '#3A8F63',
      softBg: 'rgba(58, 143, 99, 0.14)',
    },
  },
];

/**
 * Maps a stock ratio/percentage (0-100+) to its condition band.
 */
export function getStockLevelBand(percentage: number): StockLevelBand {
  const safePct = Number.isFinite(percentage) ? Math.max(0, percentage) : 0;
  if (safePct < 25) return STOCK_LEVEL_BANDS[0];
  if (safePct < 50) return STOCK_LEVEL_BANDS[1];
  if (safePct < 75) return STOCK_LEVEL_BANDS[2];
  if (safePct < 95) return STOCK_LEVEL_BANDS[3];
  return STOCK_LEVEL_BANDS[4];
}

/**
 * Resolves the Light or Dark solid & accent colors for a stock percentage.
 */
export function getStockLevelColors(
  percentage: number,
  isDark: boolean
): StockLevelColors & { key: StockLevelKey; rangeLabel: string } {
  const band = getStockLevelBand(percentage);
  const resolved = isDark ? band.dark : band.light;
  return {
    key: band.key,
    rangeLabel: band.rangeLabel,
    ...resolved,
  };
}
