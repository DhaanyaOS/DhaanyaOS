import assert from 'node:assert/strict';
import test from 'node:test';
import { warehouseHistoryQuerySchema } from '../src/lib/warehouse-history-validation.js';

const validId = '00000000-0000-4000-8000-000000000001';

test('accepts combined warehouse history filters and defaults offset', () => {
  const parsed = warehouseHistoryQuerySchema.safeParse({
    commodityId: validId,
    employeeId: validId,
    fromDate: '2026-01-01',
    toDate: '2026-01-31',
    supplier: '  ACME  ',
    customer: 'Buyer',
    direction: 'INWARD',
  });

  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.offset, 0);
    assert.equal(parsed.data.supplier, 'ACME');
  }
});

test('rejects malformed dates, reversed date ranges, invalid ids, and unsafe filter lengths', () => {
  for (const query of [
    { fromDate: '2026-02-30' },
    { fromDate: '2026-02-01', toDate: '2026-01-31' },
    { commodityId: 'not-a-uuid' },
    { supplier: 's'.repeat(101) },
    { offset: '-1' },
    { direction: 'SIDEWAYS' },
  ]) {
    assert.equal(warehouseHistoryQuerySchema.safeParse(query).success, false);
  }
});
