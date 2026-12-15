import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWarehouseHistoryExportRows,
  collectCompleteHistory,
  iterateCompleteHistory,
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
        { commodityName: 'Toor', direction: 1, enteredQuantity: 2, enteredUnit: 'METRIC_TONNE' },
        { commodityName: 'Chana', direction: 1, enteredQuantity: 5, enteredUnit: 'BAG' },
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
      entries: [{ commodityName: 'Toor', direction: -1, enteredQuantity: 2, enteredUnit: 'METRIC_TONNE' }],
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
      entries: [{ commodityName: 'Wheat', direction: 1, enteredQuantity: 4, enteredUnit: 'QUINTAL' }],
    },
  ]);

  assert.deepEqual(WAREHOUSE_HISTORY_EXPORT_HEADERS, [
    'Transaction Date',
    'Transaction Direction',
    'Commodity',
    'Employee Name',
    'Quantity',
    'Unit',
    'Supplier / Customer',
    'Vehicle Number',
  ]);
  assert.equal(WAREHOUSE_HISTORY_EXPORT_HEADERS.some((header) => /id|approval|audit/i.test(header)), false);
  assert.equal(rows.length, 4);
  assert.equal(rows[0][0] instanceof Date, true);
  assert.equal(rows[0][1], 'Inward (reversed)');
  assert.equal(rows[0][2], 'Toor');
  assert.equal(rows[0][3], 'Asha');
  assert.equal(rows[0][4], 2);
  assert.equal(rows[0][6], 'Supplier Co.');
  assert.equal(rows[1][2], 'Chana');
  assert.equal(rows[1][5], 'BAG');
  assert.equal(rows[2][1], 'Outward (reversal)');
  assert.equal(rows[3][1], 'Opening balance');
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

test('streams complete history one validated page at a time', async () => {
  const calls: number[] = [];
  const streamed: number[] = [];
  for await (const transaction of iterateCompleteHistory(async (offset, limit) => {
    calls.push(offset);
    return { transactions: [1, 2, 3].slice(offset, offset + limit), total: 3 };
  }, 2)) {
    streamed.push(transaction);
  }

  assert.deepEqual(calls, [0, 2]);
  assert.deepEqual(streamed, [1, 2, 3]);
});
