import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeActualWeightKg,
  computeEstimatedWeightKg,
  isValidPositiveDecimal,
  resolveItemWeights,
} from '../src/features/stock/stock-weights.js';
import {
  calculateStockEntryLineTotalPrice,
  calculateStockEntryTotalPrice,
} from '../src/features/stock/stock-entry-totals.js';

test('calculates Estimated Weight identically to Number of Bags x Weight per Bag and preserves unit conversions', () => {
  assert.equal(computeEstimatedWeightKg('25', 'BAG', '50'), 1250);
  assert.equal(computeEstimatedWeightKg('2.5', 'BAG', '37.5'), 93.75);
  assert.equal(computeEstimatedWeightKg('12', 'QUINTAL', null), 1200);
  assert.equal(computeEstimatedWeightKg('1.5', 'METRIC_TONNE', null), 1500);
  assert.equal(computeEstimatedWeightKg('500', 'KG', null), 500);
});

test('converts Actual Weight in KG, QUINTAL, and METRIC_TONNE accurately', () => {
  assert.equal(computeActualWeightKg('485.25', 'KG'), 485.25);
  assert.equal(computeActualWeightKg('9.85', 'QUINTAL'), 985);
  assert.equal(computeActualWeightKg('1.945', 'METRIC_TONNE'), 1945);
  assert.equal(computeActualWeightKg('', 'KG'), null);
  assert.equal(computeActualWeightKg(null, 'KG'), null);
});

test('applies COALESCE(Actual Weight, Estimated Weight) without overwriting Estimated Weight or treating missing Actual as zero', () => {
  const withActual = resolveItemWeights({
    entered_quantity: 40,
    entered_unit: 'BAG',
    bag_weight_kg: 50,
    actual_weight: 1.945,
    actual_weight_unit: 'METRIC_TONNE',
  });
  assert.equal(withActual.estimatedWeightKg, 2000);
  assert.equal(withActual.actualWeight, 1.945);
  assert.equal(withActual.actualWeightUnit, 'METRIC_TONNE');
  assert.equal(withActual.actualWeightKg, 1945);
  assert.equal(withActual.effectiveWeightKg, 1945);

  const withoutActual = resolveItemWeights({
    entered_quantity: 10,
    entered_unit: 'BAG',
    bag_weight_kg: 50,
    actual_weight: null,
    actual_weight_unit: null,
  });
  assert.equal(withoutActual.estimatedWeightKg, 500);
  assert.equal(withoutActual.actualWeight, null);
  assert.equal(withoutActual.actualWeightUnit, null);
  assert.equal(withoutActual.actualWeightKg, null);
  assert.equal(withoutActual.effectiveWeightKg, 500);
});

test('validates positive numeric decimals against zero, negative, and excessive decimal inputs', () => {
  assert.equal(isValidPositiveDecimal('10.255', 3, 1_000_000), true);
  assert.equal(isValidPositiveDecimal('0', 3, 1_000_000), false);
  assert.equal(isValidPositiveDecimal('-5', 3, 1_000_000), false);
  assert.equal(isValidPositiveDecimal('10.1234', 3, 1_000_000), false);
  assert.equal(isValidPositiveDecimal('1000001', 3, 1_000_000), false);
});

test('calculates line and total prices using Effective Weight for weight-based pricing and entered bags for BAG pricing', () => {
  // 20 bags x 50 kg = 1000 kg estimated, actual weight = 9.8 QUINTAL (980 kg) -> weight pricing uses 980 kg
  assert.equal(
    calculateStockEntryLineTotalPrice({
      enteredQuantity: '20',
      enteredUnit: 'BAG',
      bagWeightKg: '50',
      actualWeight: '9.8',
      actualWeightUnit: 'QUINTAL',
      pricePerUnit: '5000',
      priceUnit: 'QUINTAL',
    }),
    49000
  );

  // Without actual weight -> falls back to Estimated Weight 1000 kg = 1 METRIC_TONNE
  assert.equal(
    calculateStockEntryLineTotalPrice({
      enteredQuantity: '20',
      enteredUnit: 'BAG',
      bagWeightKg: '50',
      actualWeight: null,
      actualWeightUnit: null,
      pricePerUnit: '50000',
      priceUnit: 'METRIC_TONNE',
    }),
    50000
  );

  // BAG pricing still uses bag count even when Actual Weight is provided
  assert.equal(
    calculateStockEntryTotalPrice([
      {
        enteredQuantity: '20',
        enteredUnit: 'BAG',
        bagWeightKg: '50',
        actualWeight: '980',
        actualWeightUnit: 'KG',
        pricePerUnit: '2000',
        priceUnit: 'BAG',
      },
    ]),
    40000
  );
});
