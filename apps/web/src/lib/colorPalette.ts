export type StockLevelKey = 'low' | 'building' | 'steady' | 'high' | 'full';

export interface StockLevelGradientStops {
  accent: string;
  stops: readonly [string, string] | readonly [string, string, string];
  cssGradient: string;
  softBg: string;
}

export interface StockLevelBand {
  key: StockLevelKey;
  rangeLabel: string;
  light: StockLevelGradientStops;
  dark: StockLevelGradientStops;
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
 * Condition-driven gradient bands for stock graphs and warehouse capacity visualizations:
 * - Low (<25%): Semantic Red alert
 * - In-between (25%-<95%): 3 progressive gradients inspired by the DhaanyaOS logo
 *   (Wheat Terracotta->Gold, Arc Gold->Sage Teal->Cerulean, Growth Navy->Cerulean)
 * - Full / Over-full (>=95%, including >=100%): Semantic Mandi Green
 */
export const STOCK_LEVEL_BANDS: readonly StockLevelBand[] = [
  {
    key: 'low',
    rangeLabel: '<25%',
    light: {
      accent: '#DC2626',
      stops: ['#DC2626', '#BE123C'],
      cssGradient: 'linear-gradient(90deg, #DC2626 0%, #BE123C 100%)',
      softBg: 'rgba(220, 38, 38, 0.12)',
    },
    dark: {
      accent: '#FB7185',
      stops: ['#F87171', '#FB7185'],
      cssGradient: 'linear-gradient(90deg, #F87171 0%, #FB7185 100%)',
      softBg: 'rgba(248, 113, 113, 0.16)',
    },
  },
  {
    key: 'building',
    rangeLabel: '25–49%',
    light: {
      accent: '#B45309',
      stops: ['#C85A17', '#E59819', '#F4B51B'],
      cssGradient: 'linear-gradient(90deg, #C85A17 0%, #E59819 55%, #F4B51B 100%)',
      softBg: 'rgba(217, 130, 24, 0.14)',
    },
    dark: {
      accent: '#FBBF24',
      stops: ['#FB923C', '#FBBF24', '#FACC15'],
      cssGradient: 'linear-gradient(90deg, #FB923C 0%, #FBBF24 55%, #FACC15 100%)',
      softBg: 'rgba(251, 191, 36, 0.16)',
    },
  },
  {
    key: 'steady',
    rangeLabel: '50–74%',
    light: {
      accent: '#137A9C',
      stops: ['#F4B51B', '#3B9A9C', '#258DB1'],
      cssGradient: 'linear-gradient(90deg, #F4B51B 0%, #3B9A9C 52%, #258DB1 100%)',
      softBg: 'rgba(37, 141, 177, 0.13)',
    },
    dark: {
      accent: '#22D3EE',
      stops: ['#FACC15', '#2DD4BF', '#22D3EE'],
      cssGradient: 'linear-gradient(90deg, #FACC15 0%, #2DD4BF 52%, #22D3EE 100%)',
      softBg: 'rgba(34, 211, 238, 0.16)',
    },
  },
  {
    key: 'high',
    rangeLabel: '75–94%',
    light: {
      accent: '#15548A',
      stops: ['#0E3B63', '#15548A', '#258DB1'],
      cssGradient: 'linear-gradient(90deg, #0E3B63 0%, #15548A 48%, #258DB1 100%)',
      softBg: 'rgba(21, 84, 138, 0.12)',
    },
    dark: {
      accent: '#38BDF8',
      stops: ['#258DB1', '#38BDF8', '#60A5FA'],
      cssGradient: 'linear-gradient(90deg, #258DB1 0%, #38BDF8 55%, #60A5FA 100%)',
      softBg: 'rgba(56, 189, 248, 0.16)',
    },
  },
  {
    key: 'full',
    rangeLabel: '95%+',
    light: {
      accent: '#15803D',
      stops: ['#15803D', '#16A34A', '#22C55E'],
      cssGradient: 'linear-gradient(90deg, #15803D 0%, #16A34A 60%, #22C55E 100%)',
      softBg: 'rgba(21, 128, 61, 0.12)',
    },
    dark: {
      accent: '#4ADE80',
      stops: ['#22C55E', '#4ADE80'],
      cssGradient: 'linear-gradient(90deg, #22C55E 0%, #4ADE80 100%)',
      softBg: 'rgba(74, 222, 128, 0.16)',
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
 * Resolves the Light or Dark gradient stops & accent colors for a stock percentage.
 */
export function getStockLevelColors(
  percentage: number,
  isDark: boolean
): StockLevelGradientStops & { key: StockLevelKey; rangeLabel: string } {
  const band = getStockLevelBand(percentage);
  const resolved = isDark ? band.dark : band.light;
  return {
    key: band.key,
    rangeLabel: band.rangeLabel,
    ...resolved,
  };
}
