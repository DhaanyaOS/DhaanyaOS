import { StockSubmissionItemInput, StockPriceUnit } from '../../lib/api';
import { computeActualWeightKg, computeEstimatedWeightKg, isValidPositiveDecimal } from './stock-weights';

type StockEntryLineForTotals = Pick<
  StockSubmissionItemInput,
  'enteredQuantity' | 'enteredUnit' | 'bagWeightKg' | 'actualWeight' | 'actualWeightUnit' | 'pricePerUnit' | 'priceUnit'
>;

function getQuantityInPriceUnit(line: StockEntryLineForTotals, priceUnit: StockPriceUnit): number | null {
  if (!isValidPositiveDecimal(line.enteredQuantity, 3, 1_000_000)) return null;
  const quantity = Number(line.enteredQuantity);
  if (line.enteredUnit === 'BAG' && !isValidPositiveDecimal(line.bagWeightKg || '', 3, 10_000)) {
    return null;
  }

  const estimatedKg = computeEstimatedWeightKg(line.enteredQuantity, line.enteredUnit, line.bagWeightKg);
  if (estimatedKg === null || estimatedKg <= 0) return null;

  const hasActualText = Boolean(line.actualWeight && line.actualWeight.trim());
  let effectiveWeightKg = estimatedKg;
  if (hasActualText) {
    if (!isValidPositiveDecimal(line.actualWeight!, 3, 1_000_000) || !line.actualWeightUnit) {
      return null;
    }
    const actualKg = computeActualWeightKg(line.actualWeight, line.actualWeightUnit);
    if (actualKg === null || actualKg <= 0) return null;
    effectiveWeightKg = actualKg;
  }

  switch (priceUnit) {
    case 'KG':
      return effectiveWeightKg;
    case 'QUINTAL':
      return effectiveWeightKg / 100;
    case 'METRIC_TONNE':
      return effectiveWeightKg / 1000;
    case 'BAG':
      return line.enteredUnit === 'BAG' ? quantity : null;
  }
}

export function calculateStockEntryLineTotalPrice(line: StockEntryLineForTotals): number | null {
  if (!line.pricePerUnit || !line.priceUnit || !isValidPositiveDecimal(line.pricePerUnit, 4, Number.MAX_SAFE_INTEGER)) {
    return null;
  }

  const quantityInPriceUnit = getQuantityInPriceUnit(line, line.priceUnit);
  return quantityInPriceUnit === null ? null : quantityInPriceUnit * Number(line.pricePerUnit);
}

export function calculateStockEntryTotalPrice(lines: StockEntryLineForTotals[]): number | null {
  if (lines.length === 0) return null;

  const lineTotals = lines.map(calculateStockEntryLineTotalPrice);
  const validTotals = lineTotals.filter((lineTotal): lineTotal is number => lineTotal !== null);
  if (validTotals.length !== lineTotals.length) return null;
  return validTotals.reduce((total, lineTotal) => total + lineTotal, 0);
}

export function computeStockLineTotalPrice(params: {
  enteredQuantity: number | string;
  enteredUnit: string;
  effectiveWeightKg: number;
  pricePerUnit?: number | string | null;
  priceUnit?: string | null;
}): number | null {
  const qty = Number(params.enteredQuantity);
  const price =
    params.pricePerUnit === null ||
    params.pricePerUnit === undefined ||
    params.pricePerUnit === ''
      ? NaN
      : Number(params.pricePerUnit);
  const priceUnit = params.priceUnit ? params.priceUnit.trim().toUpperCase() : '';
  const enteredUnit = params.enteredUnit.trim().toUpperCase();

  if (
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(params.effectiveWeightKg) ||
    params.effectiveWeightKg <= 0 ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !priceUnit
  ) {
    return null;
  }

  let quantityInPriceUnit: number | null = null;
  if (priceUnit === 'KG') quantityInPriceUnit = params.effectiveWeightKg;
  else if (priceUnit === 'QUINTAL') quantityInPriceUnit = params.effectiveWeightKg / 100;
  else if (priceUnit === 'METRIC_TONNE') quantityInPriceUnit = params.effectiveWeightKg / 1000;
  else if (priceUnit === 'BAG') quantityInPriceUnit = enteredUnit === 'BAG' ? qty : null;

  if (quantityInPriceUnit === null || !Number.isFinite(quantityInPriceUnit)) {
    return null;
  }

  return Math.round(quantityInPriceUnit * price * 100) / 100;
}
