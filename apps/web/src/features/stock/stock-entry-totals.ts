import { StockSubmissionItemInput, StockPriceUnit } from '../../lib/api';

type StockEntryLineForTotals = Pick<
  StockSubmissionItemInput,
  'enteredQuantity' | 'enteredUnit' | 'bagWeightKg' | 'pricePerUnit' | 'priceUnit'
>;

function isPositiveDecimal(value: string, maxDecimals: number): boolean {
  const match = new RegExp(`^\\d+(?:\\.\\d{1,${maxDecimals}})?$`).exec(value.trim());
  return Boolean(match && Number.isFinite(Number(value)) && Number(value) > 0);
}

function getQuantityInPriceUnit(line: StockEntryLineForTotals, priceUnit: StockPriceUnit): number | null {
  if (!isPositiveDecimal(line.enteredQuantity, 3) || Number(line.enteredQuantity) > 1_000_000) return null;
  const quantity = Number(line.enteredQuantity);
  let quantityKg: number;

  if (line.enteredUnit === 'BAG') {
    if (!isPositiveDecimal(line.bagWeightKg || '', 3) || Number(line.bagWeightKg) > 10_000) return null;
    quantityKg = quantity * Number(line.bagWeightKg);
  } else {
    const kgPerUnit = {
      KG: 1,
      QUINTAL: 100,
      METRIC_TONNE: 1000,
    }[line.enteredUnit];
    quantityKg = quantity * kgPerUnit;
  }

  switch (priceUnit) {
    case 'KG':
      return quantityKg;
    case 'QUINTAL':
      return quantityKg / 100;
    case 'METRIC_TONNE':
      return quantityKg / 1000;
    case 'BAG':
      return line.enteredUnit === 'BAG' ? quantity : null;
  }
}

export function calculateStockEntryLineTotalPrice(line: StockEntryLineForTotals): number | null {
  if (!line.pricePerUnit || !line.priceUnit || !isPositiveDecimal(line.pricePerUnit, 4)) {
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
