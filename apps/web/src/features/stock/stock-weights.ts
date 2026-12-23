import type { StockActualWeightUnit, StockTransactionReview } from '../../lib/api';

export type EnteredStockUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';

const UNIT_KG_FACTORS: Record<StockActualWeightUnit, number> = {
  KG: 1,
  QUINTAL: 100,
  METRIC_TONNE: 1000,
};

export function roundStockKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function normalizeActualWeightUnit(unit: string | null | undefined): StockActualWeightUnit | null {
  if (!unit) return null;
  const upper = unit.trim().toUpperCase();
  if (upper === 'KG' || upper === 'QUINTAL' || upper === 'METRIC_TONNE') {
    return upper;
  }
  return null;
}

export function isValidPositiveDecimal(value: string, maxDecimals: number, maxValue: number): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`);
  if (!pattern.test(trimmed)) return false;
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 && num <= maxValue;
}

export function computeEstimatedWeightKg(
  enteredQuantity: number | string,
  enteredUnit: EnteredStockUnit,
  bagWeightKg: number | string | null | undefined
): number | null {
  const qty = Number(enteredQuantity);
  if (!Number.isFinite(qty) || qty <= 0) return null;

  if (enteredUnit === 'BAG') {
    const bag = Number(bagWeightKg);
    if (!Number.isFinite(bag) || bag <= 0) return null;
    return roundStockKg(qty * bag);
  }

  return roundStockKg(qty * UNIT_KG_FACTORS[enteredUnit]);
}

export function computeActualWeightKg(
  actualWeight: number | string | null | undefined,
  actualWeightUnit: StockActualWeightUnit | string | null | undefined
): number | null {
  if (actualWeight === null || actualWeight === undefined) return null;
  const raw = typeof actualWeight === 'string' ? actualWeight.trim() : String(actualWeight);
  if (!raw) return null;
  const unit = normalizeActualWeightUnit(actualWeightUnit);
  if (!unit) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return roundStockKg(num * UNIT_KG_FACTORS[unit]);
}

export function resolveItemWeights(item: {
  enteredQuantity?: number | string | null;
  entered_quantity?: number | string | null;
  enteredUnit?: EnteredStockUnit | string | null;
  entered_unit?: EnteredStockUnit | string | null;
  bagWeightKg?: number | string | null;
  bag_weight_kg?: number | string | null;
  estimatedWeightKg?: number | string | null;
  estimated_weight_kg?: number | string | null;
  actualWeight?: number | string | null;
  actual_weight?: number | string | null;
  actualWeightUnit?: StockActualWeightUnit | string | null;
  actual_weight_unit?: StockActualWeightUnit | string | null;
  actualWeightKg?: number | string | null;
  actual_weight_kg?: number | string | null;
  effectiveWeightKg?: number | string | null;
  effective_weight_kg?: number | string | null;
  quantityKg?: number | string | null;
}): {
  estimatedWeightKg: number;
  actualWeight: number | null;
  actualWeightUnit: StockActualWeightUnit | null;
  actualWeightKg: number | null;
  effectiveWeightKg: number;
} {
  const enteredQuantity = item.enteredQuantity ?? item.entered_quantity ?? 0;
  const enteredUnit = ((item.enteredUnit ?? item.entered_unit ?? 'KG') as EnteredStockUnit);
  const bagWeightKg = item.bagWeightKg ?? item.bag_weight_kg ?? null;

  const rawEstimated = item.estimatedWeightKg ?? item.estimated_weight_kg;
  const estimatedWeightKg =
    rawEstimated !== null && rawEstimated !== undefined && Number.isFinite(Number(rawEstimated))
      ? roundStockKg(Number(rawEstimated))
      : (computeEstimatedWeightKg(enteredQuantity, enteredUnit, bagWeightKg) ?? 0);

  const rawActual = item.actualWeight ?? item.actual_weight ?? null;
  const actualWeightNum =
    rawActual !== null && rawActual !== undefined && String(rawActual).trim() !== ''
      ? Number(rawActual)
      : null;
  const actualWeightUnit =
    actualWeightNum !== null && Number.isFinite(actualWeightNum) && actualWeightNum > 0
      ? normalizeActualWeightUnit(item.actualWeightUnit ?? item.actual_weight_unit)
      : null;
  const rawActualKg = item.actualWeightKg ?? item.actual_weight_kg;
  const actualWeightKg =
    rawActualKg !== null && rawActualKg !== undefined && Number.isFinite(Number(rawActualKg))
      ? roundStockKg(Number(rawActualKg))
      : computeActualWeightKg(actualWeightNum, actualWeightUnit);

  const rawEffective = item.effectiveWeightKg ?? item.effective_weight_kg ?? item.quantityKg;
  const effectiveWeightKg =
    rawEffective !== null && rawEffective !== undefined && Number.isFinite(Number(rawEffective))
      ? roundStockKg(Number(rawEffective))
      : actualWeightKg ?? estimatedWeightKg;

  return {
    estimatedWeightKg,
    actualWeight: actualWeightUnit ? roundStockKg(actualWeightNum!) : null,
    actualWeightUnit,
    actualWeightKg,
    effectiveWeightKg,
  };
}

export function getApprovedActualWeightChanges(review: StockTransactionReview): Array<{
  commodityId: string;
  before: string | null;
  after: string | null;
}> {
  if (review.event_type !== 'APPROVED') return [];
  const beforeItems = review.before_snapshot?.items;
  const afterItems = review.after_snapshot?.items;
  if (!Array.isArray(beforeItems) || !Array.isArray(afterItems)) return [];

  const itemKey = (item: unknown): string | null =>
    item && typeof item === 'object' && 'id' in item && typeof item.id === 'string'
      ? item.id
      : null;

  const formatWeight = (item: unknown): string | null => {
    if (!item || typeof item !== 'object' || !('actual_weight' in item) || !('actual_weight_unit' in item)) {
      return null;
    }
    const weight = item.actual_weight;
    const unit = item.actual_weight_unit;
    if ((typeof weight !== 'string' && typeof weight !== 'number') || typeof unit !== 'string') {
      return null;
    }
    const kg = computeActualWeightKg(weight, unit);
    const kgText = kg !== null ? ` (${(kg / 1000).toFixed(3)} T)` : '';
    return `${Number(weight)} ${unit}${kgText}`;
  };

  const beforeById = new Map(beforeItems.map((item) => [itemKey(item), formatWeight(item)]));

  return afterItems.flatMap((item) => {
    if (!item || typeof item !== 'object' || !('commodity_id' in item) || typeof item.commodity_id !== 'string') {
      return [];
    }
    const id = itemKey(item);
    if (!id) return [];
    const before = beforeById.get(id) ?? null;
    const after = formatWeight(item);
    if (before === after) return [];
    return [{ commodityId: item.commodity_id, before, after }];
  });
}
