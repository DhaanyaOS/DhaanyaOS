import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWarehouseHistoryExportRows,
  collectCompleteHistory,
  WAREHOUSE_HISTORY_EXPORT_HEADERS,
} from '../src/lib/warehouse-history-export.js';

test('exports every commodity line with business-facing columns and reversal semantics', () => {
  const rows = buildWarehouseHistoryExportRows([
    {
      transactionDate: '2026-12-15',
      documentNumber: 'WH-001-000001',
      transactionType: 'INWARD',
      status: 'REVERSED',
      actorName: 'Asha',
      actorRole: 'EMPLOYEE',
      supplierName: 'Supplier Co.',
      customerName: null,
      vehicleNumber: 'MH12AB1234',
      reversalOfDocumentNumber: null,
      entries: [
        { commodityName: 'Toor', enteredQuantity: 2, enteredUnit: 'METRIC_TONNE' },
        { commodityName: 'Chana', enteredQuantity: 5, enteredUnit: 'BAG' },
      ],
    },
    {
      transactionDate: '2026-12-14',
      documentNumber: 'WH-001-000002',
      transactionType: 'REVERSAL',
      status: 'POSTED',
      actorName: 'Owner',
      actorRole: 'OWNER_ADMIN',
      supplierName: 'Supplier Co.',
      customerName: null,
      vehicleNumber: null,
      reversalOfDocumentNumber: 'WH-001-000001',
      entries: [{ commodityName: 'Toor', enteredQuantity: 2, enteredUnit: 'METRIC_TONNE' }],
    },
    {
      transactionDate: '2026-12-13',
      documentNumber: 'WH-001-OPENING',
      transactionType: 'OPENING',
      status: 'POSTED',
      actorName: 'Admin',
      actorRole: 'OWNER_ADMIN',
      supplierName: null,
      customerName: null,
      vehicleNumber: null,
      reversalOfDocumentNumber: null,
      entries: [{ commodityName: 'Wheat', enteredQuantity: 4, enteredUnit: 'QUINTAL' }],
    },
  ]);

  assert.equal(WAREHOUSE_HISTORY_EXPORT_HEADERS.includes('Employee'), true);
  assert.equal(WAREHOUSE_HISTORY_EXPORT_HEADERS.some((header) => /id|approval|audit/i.test(header)), false);
  assert.equal(rows.length, 4);
  assert.equal(rows[0][2], 'INWARD — reversed original');
  assert.equal(rows[0][3], 'Asha (Employee)');
  assert.equal(rows[0][6], 'Toor');
  assert.equal(rows[0][7], 2);
  assert.equal(rows[1][6], 'Chana');
  assert.equal(rows[1][8], 'BAG');
  assert.equal(rows[2][2], 'Reversal of WH-001-000001');
  assert.equal(rows[3][2], 'Opening balance');
});

test('collects all export batches and fails rather than returning a partial dataset', async () => {
  const all = Array.from({ length: 205 }, (_, index) => index);
  const calls: number[] = [];
  const results = await collectCompleteHistory(async (offset, limit) => {
    calls.push(offset);
    return { transactions: all.slice(offset, offset + limit), total: all.length };
  }, 100);

  assert.deepEqual(calls, [0, 100, 200]);
  assert.deepEqual(results, all);

  await assert.rejects(
    collectCompleteHistory(async () => ({ transactions: [], total: 3 }), 2),
    /ended before all matching records/
  );
});
