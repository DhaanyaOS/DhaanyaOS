import assert from 'node:assert/strict';
import test from 'node:test';
import {
  approveStockSubmissionBodySchema,
  directStockTransactionBodySchema,
} from '../src/lib/stock-validation.js';

const directPayload = {
  warehouseId: '00000000-0000-4000-8000-000000000001',
  transactionType: 'INWARD',
  transactionDate: '2026-12-13',
  idempotencyKey: 'test-stock-transaction',
  items: [{
    commodityId: '00000000-0000-4000-8000-000000000002',
    enteredQuantity: '2.5',
    enteredUnit: 'BAG',
    bagWeightKg: '37.5',
  }],
};

test('accepts legacy stock lines without optional prices', () => {
  assert.equal(directStockTransactionBodySchema.safeParse(directPayload).success, true);
});

test('accepts price units independently of the entered quantity unit', () => {
  const parsed = directStockTransactionBodySchema.safeParse({
    ...directPayload,
    vehicleNumber: 'MH12AB1234',
    senderName: 'Supplier',
    senderCity: 'Pune',
    items: [{
      ...directPayload.items[0],
      pricePerUnit: '123.4567',
      priceUnit: 'METRIC_TONNE',
    }],
  });
  assert.equal(parsed.success, true);
});

test('rejects invalid prices and missing price-unit pairs', () => {
  for (const item of [
    { ...directPayload.items[0], pricePerUnit: '0', priceUnit: 'KG' },
    { ...directPayload.items[0], pricePerUnit: '1.23456', priceUnit: 'KG' },
    { ...directPayload.items[0], pricePerUnit: '10', priceUnit: null },
    { ...directPayload.items[0], pricePerUnit: null, priceUnit: 'BAG' },
  ]) {
    assert.equal(directStockTransactionBodySchema.safeParse({ ...directPayload, items: [item] }).success, false);
  }
});

test('rejects invalid and duplicate approval price overrides', () => {
  const id = '00000000-0000-4000-8000-000000000003';
  assert.equal(approveStockSubmissionBodySchema.safeParse({
    priceOverrides: [{ submissionItemId: id, pricePerUnit: '15', priceUnit: 'INVALID' }],
  }).success, false);

  assert.equal(approveStockSubmissionBodySchema.safeParse({
    priceOverrides: [
      { submissionItemId: id, pricePerUnit: null, priceUnit: null },
      { submissionItemId: id, pricePerUnit: '15', priceUnit: 'KG' },
    ],
  }).success, false);
});

test('accepts optional actual weight in KG, QUINTAL, and METRIC_TONNE and rejects BAG or unpaired units', () => {
  for (const unit of ['KG', 'QUINTAL', 'METRIC_TONNE'] as const) {
    assert.equal(
      directStockTransactionBodySchema.safeParse({
        ...directPayload,
        items: [{ ...directPayload.items[0], actualWeight: '94.5', actualWeightUnit: unit }],
      }).success,
      true
    );
  }

  for (const invalid of [
    { actualWeight: '0', actualWeightUnit: 'KG' },
    { actualWeight: '-5', actualWeightUnit: 'KG' },
    { actualWeight: '1.2345', actualWeightUnit: 'KG' },
    { actualWeight: '10', actualWeightUnit: null },
    { actualWeight: null, actualWeightUnit: 'QUINTAL' },
    { actualWeight: '10', actualWeightUnit: 'BAG' },
  ]) {
    assert.equal(
      directStockTransactionBodySchema.safeParse({
        ...directPayload,
        items: [{ ...directPayload.items[0], ...invalid }],
      }).success,
      false
    );
  }

  const id = '00000000-0000-4000-8000-000000000003';
  assert.equal(
    approveStockSubmissionBodySchema.safeParse({
      priceOverrides: [
        {
          submissionItemId: id,
          pricePerUnit: '50',
          priceUnit: 'KG',
          actualWeight: '12.5',
          actualWeightUnit: 'QUINTAL',
        },
      ],
    }).success,
    true
  );
  assert.equal(
    approveStockSubmissionBodySchema.safeParse({
      priceOverrides: [
        {
          submissionItemId: id,
          pricePerUnit: null,
          priceUnit: null,
          actualWeight: '12.5',
          actualWeightUnit: null,
        },
      ],
    }).success,
    false
  );
});
