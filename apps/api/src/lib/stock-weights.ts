export type EnteredStockUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
export type ActualWeightUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE';

const UNIT_FACTORS_TO_KG: Record<ActualWeightUnit, number> = {
  KG: 1,
  QUINTAL: 100,
  METRIC_TONNE: 1000,
};

export function roundWeightKg(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function normalizeActualWeightUnit(unit: string | null | undefined): ActualWeightUnit | null {
  if (!unit) return null;
  const normalized = unit.trim().toUpperCase();
  if (normalized === 'KG' || normalized === 'QUINTAL' || normalized === 'METRIC_TONNE') {
    return normalized;
  }
  return null;
}

export function computeEstimatedWeightKg(
  enteredQuantity: number,
  enteredUnit: EnteredStockUnit,
  bagWeightKg: number | null
): number {
  const factor =
    enteredUnit === 'BAG'
      ? Number(bagWeightKg || 0)
      : UNIT_FACTORS_TO_KG[enteredUnit];
  return roundWeightKg(Number(enteredQuantity || 0) * factor);
}

export function computeActualWeightKg(
  actualWeight: number | null | undefined,
  actualWeightUnit: ActualWeightUnit | null | undefined
): number | null {
  if (actualWeight === null || actualWeight === undefined || !actualWeightUnit) {
    return null;
  }
  return roundWeightKg(Number(actualWeight) * UNIT_FACTORS_TO_KG[actualWeightUnit]);
}

export function computeEffectiveWeightKg(params: {
  enteredQuantity: number;
  enteredUnit: EnteredStockUnit;
  bagWeightKg: number | null;
  actualWeight?: number | null;
  actualWeightUnit?: ActualWeightUnit | null;
  estimatedWeightKg?: number | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number | null;
}): {
  estimatedWeightKg: number;
  actualWeight: number | null;
  actualWeightUnit: ActualWeightUnit | null;
  actualWeightKg: number | null;
  effectiveWeightKg: number;
} {
  const estimatedWeightKg =
    params.estimatedWeightKg !== null && params.estimatedWeightKg !== undefined
      ? roundWeightKg(Number(params.estimatedWeightKg))
      : computeEstimatedWeightKg(params.enteredQuantity, params.enteredUnit, params.bagWeightKg);

  const actualWeight =
    params.actualWeight !== null && params.actualWeight !== undefined
      ? roundWeightKg(Number(params.actualWeight))
      : null;
  const actualWeightUnit = actualWeight !== null ? params.actualWeightUnit ?? null : null;
  const actualWeightKg =
    params.actualWeightKg !== null && params.actualWeightKg !== undefined
      ? roundWeightKg(Number(params.actualWeightKg))
      : computeActualWeightKg(actualWeight, actualWeightUnit);

  const effectiveWeightKg =
    params.effectiveWeightKg !== null && params.effectiveWeightKg !== undefined
      ? roundWeightKg(Number(params.effectiveWeightKg))
      : actualWeightKg ?? estimatedWeightKg;

  return {
    estimatedWeightKg,
    actualWeight,
    actualWeightUnit,
    actualWeightKg,
    effectiveWeightKg,
  };
}
