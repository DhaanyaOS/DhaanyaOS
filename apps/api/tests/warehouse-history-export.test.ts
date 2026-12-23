import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildWarehouseHistoryExportRows,
  collectCompleteHistory,
  iterateCompleteHistory,
  WAREHOUSE_HISTORY_EXPORT_HEADERS,
} from '../src/lib/warehouse-history-export.js';
import {
  buildUnifiedStockHistoryExcelWorkbook,
  buildUnifiedStockHistoryPdfDefinition,
  buildWarehouseStockHistoryExcelWorkbook,
  buildWarehouseStockHistoryPdfDefinition,
} from '../src/lib/stock-history-export.js';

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

test('unified stock history PDF follows branded style, respects exportScope & commodity filter, and aggregates totals', () => {
  const def = buildUnifiedStockHistoryPdfDefinition({
    businessName: 'Kishor_Agro',
    exportScope: 'COMMODITY_DETAILS',
    scopeSubject: { label: 'Commodity', value: 'Soyabean' },
    filterLabels: ['Warehouse: A_Warehouse (WH-001)'],
    commodityFilterId: 'comm-soy',
    hasExplicitStatusFilter: false,
    generatedAt: '2026-12-17T12:00:00.000Z',
    entries: [
      {
        id: 'tx:later',
        entrySource: 'DIRECT',
        documentNumber: 'STK-000002',
        reversalOfDocumentNumber: null,
        warehouseId: 'wh-1',
        warehouseName: 'A_Warehouse',
        warehouseCode: 'WH-001',
        transactionType: 'OUTWARD',
        status: 'POSTED',
        transactionDate: '2026-12-16',
        createdAt: '2026-12-16T14:00:00.000Z',
        actorUserId: 'u-owner',
        actorRole: 'OWNER_ADMIN',
        actorName: 'Harshwardhan',
        actorEmployeeCode: null,
        referenceNumber: null,
        vehicleNumber: null,
        senderName: null,
        senderCity: null,
        receiverName: 'Mill C',
        receiverCity: 'Nashik',
        supplierName: null,
        customerName: 'Mill C',
        notes: null,
        rejectionReason: null,
        items: [
          {
            id: 'i-soy-out',
            commodityId: 'comm-soy',
            commodityName: 'Soyabean',
            entryType: 'OUTWARD',
            direction: -1,
            enteredQuantity: 10,
            enteredUnit: 'BAG',
            bagWeightKg: 30,
            quantityKg: 300,
            signedQuantityKg: -300,
            pricePerUnit: 1800,
            priceUnit: 'BAG',
          },
          {
            id: 'i-toor-out',
            commodityId: 'comm-toor',
            commodityName: 'Toor_Daal',
            entryType: 'OUTWARD',
            direction: -1,
            enteredQuantity: 20,
            enteredUnit: 'BAG',
            bagWeightKg: 30,
            quantityKg: 600,
            signedQuantityKg: -600,
            pricePerUnit: 2000,
            priceUnit: 'BAG',
          },
        ],
      },
      {
        id: 'sub:earlier',
        entrySource: 'SUBMISSION',
        documentNumber: 'STK-000001',
        reversalOfDocumentNumber: null,
        warehouseId: 'wh-1',
        warehouseName: 'A_Warehouse',
        warehouseCode: 'WH-001',
        transactionType: 'INWARD',
        status: 'APPROVED',
        transactionDate: '2026-12-15',
        createdAt: '2026-12-15T09:00:00.000Z',
        actorUserId: 'u-emp',
        actorRole: 'EMPLOYEE',
        actorName: 'harsh',
        actorEmployeeCode: 'EMP-001',
        referenceNumber: 'REF-1',
        vehicleNumber: 'MH12AB1234',
        senderName: 'Farm A',
        senderCity: 'Pune',
        receiverName: null,
        receiverCity: null,
        supplierName: 'Farm A',
        customerName: null,
        notes: 'Clean bags',
        rejectionReason: null,
        items: [
          {
            id: 'i-soy-in',
            commodityId: 'comm-soy',
            commodityName: 'Soyabean',
            entryType: 'INWARD',
            direction: 1,
            enteredQuantity: 2,
            enteredUnit: 'METRIC_TONNE',
            bagWeightKg: null,
            quantityKg: 2000,
            signedQuantityKg: 2000,
            pricePerUnit: 50000,
            priceUnit: 'METRIC_TONNE',
          },
        ],
      },
    ],
  });

  const content = def.content as Array<Record<string, unknown>>;
  const headerCols = content[0].columns as Array<Record<string, unknown>>;
  assert.equal(headerCols[1].text, 'Commodity Stock Transaction Report');

  const metaStack = (content[2].stack as Array<{ text: Array<{ text: string }> }>).map((row) =>
    row.text.map((s) => s.text).join('')
  );
  assert.match(metaStack[0], /Commodity: Soyabean/);
  assert.match(metaStack[1], /Source: Commodity Stock Details/);
  assert.match(metaStack[1], /Warehouse: A_Warehouse \(WH-001\)/);
  assert.equal(/IST/i.test(metaStack.join(' ')), false);

  const mainTable = content[5].table as {
    dontBreakRows?: boolean;
    body: Array<Array<string | { text: string }>>;
  };
  assert.equal(mainTable.dontBreakRows, true);
  const rows = mainTable.body;

  // Earliest entry (Dec 15) first with Sr. No. 1, latest (Dec 16) second with Sr. No. 2
  assert.equal(rows[1][0], '1');
  assert.match(String(rows[1][2]), /harsh \(Employee · EMP-001\)/);
  assert.equal(rows[1][5], 'MH12AB1234');

  // Entry 2 filtered to Soyabean only (-300 kg), Owner without '/ Admin'
  assert.equal(rows[2][0], '2');
  assert.match(String(rows[2][2]), /Harshwardhan \(Owner\)/);
  assert.equal(/Admin/i.test(String(rows[2][2])), false);
  assert.equal(/Toor_Daal/.test(String(rows[2][3])), false);

  // Total row reflects Soyabean only (+2000 inward, -300 outward, +1700 net, 1,18,000 total)
  const totalRow = rows[rows.length - 1];
  const aggWeight = typeof totalRow[3] === 'string' ? totalRow[3] : totalRow[3].text;
  const aggVal = typeof totalRow[4] === 'string' ? totalRow[4] : totalRow[4].text;
  assert.match(aggWeight, /Inward: \+2,000 kg \(2\.000 T\)/);
  assert.match(aggWeight, /Outward: -300 kg \(0\.300 T\)/);
  assert.match(aggWeight, /Net: \+1,700 kg \(1\.700 T\)/);
  assert.match(aggVal, /Total: INR 1,18,000\.00/);
});

test('warehouse scoped history PDF follows branded layout, Owner label, chronological order, and aggregate row', () => {
  const def = buildWarehouseStockHistoryPdfDefinition({
    businessName: 'Kishor_Agro',
    warehouseName: 'A_Warehouse',
    warehouseCode: 'WH-001',
    filterLabels: ['Direction: INWARD'],
    generatedAt: '2026-12-17T12:00:00.000Z',
    transactions: [
      {
        id: 'tx-1',
        documentNumber: 'STK-000001',
        transactionType: 'INWARD',
        status: 'POSTED',
        transactionDate: '2026-12-15',
        referenceNumber: 'REF-10',
        vehicleNumber: 'MH14AA1111',
        supplierName: 'Farm Z',
        customerName: null,
        createdAt: '2026-12-15T10:00:00.000Z',
        actorUserId: 'u-1',
        actorRole: 'OWNER_ADMIN',
        actorName: 'Harshwardhan',
        reversalOfDocumentNumber: null,
        entries: [
          {
            id: 'e-1',
            commodityId: 'c-1',
            commodityName: 'Toor_Daal',
            entryType: 'INWARD',
            direction: 1,
            enteredQuantity: 10,
            enteredUnit: 'QUINTAL',
            bagWeightKg: null,
            quantityKg: 1000,
          },
        ],
      },
    ],
  });

  const content = def.content as Array<Record<string, unknown>>;
  const headerCols = content[0].columns as Array<Record<string, unknown>>;
  assert.equal(headerCols[1].text, 'Warehouse Stock Transaction Report');
  const mainTable = content[5].table as { dontBreakRows?: boolean; body: Array<Array<string | { text: string }>> };
  assert.equal(mainTable.dontBreakRows, true);
  assert.match(String(mainTable.body[1][2]), /Harshwardhan \(Owner\)/);
  assert.equal(mainTable.body[1][4], 'MH14AA1111');
  const totalWeight =
    typeof mainTable.body[2][3] === 'string' ? mainTable.body[2][3] : mainTable.body[2][3].text;
  assert.match(totalWeight, /Inward: \+1,000 kg \(1\.000 T\)/);
});

test('unified & warehouse Excel workbooks follow branded style, scope, commodity filter, chronological order, and totals', () => {
  const unifiedWorkbook = buildUnifiedStockHistoryExcelWorkbook({
    businessName: 'Kishor_Agro',
    exportScope: 'COMMODITY_DETAILS',
    scopeSubject: { label: 'Commodity', value: 'Soyabean' },
    filterLabels: ['Warehouse: A_Warehouse (WH-001)'],
    commodityFilterId: 'c-soy',
    hasExplicitStatusFilter: false,
    generatedAt: '2026-12-17T12:00:00.000Z',
    entries: [
      {
        id: 'tx-latest',
        entrySource: 'DIRECT',
        documentNumber: 'STK-000002',
        reversalOfDocumentNumber: null,
        warehouseId: 'wh-1',
        warehouseName: 'A_Warehouse',
        warehouseCode: 'WH-001',
        transactionType: 'OUTWARD',
        status: 'POSTED',
        transactionDate: '2026-12-16',
        createdAt: '2026-12-16T10:00:00.000Z',
        actorUserId: 'u-1',
        actorRole: 'OWNER_ADMIN',
        actorName: 'Harshwardhan',
        actorEmployeeCode: null,
        referenceNumber: null,
        vehicleNumber: null,
        senderName: null,
        senderCity: null,
        receiverName: 'Buyer A',
        receiverCity: 'Pune',
        supplierName: null,
        customerName: 'Buyer A',
        notes: null,
        rejectionReason: null,
        items: [
          {
            id: 'i-soy-out',
            commodityId: 'c-soy',
            commodityName: 'Soyabean',
            entryType: 'OUTWARD',
            direction: -1,
            enteredQuantity: 10,
            enteredUnit: 'BAG',
            bagWeightKg: 30,
            quantityKg: 300,
            signedQuantityKg: -300,
            pricePerUnit: 1800,
            priceUnit: 'BAG',
          },
          {
            id: 'i-toor-out',
            commodityId: 'c-toor',
            commodityName: 'Toor_Daal',
            entryType: 'OUTWARD',
            direction: -1,
            enteredQuantity: 5,
            enteredUnit: 'BAG',
            bagWeightKg: 30,
            quantityKg: 150,
            signedQuantityKg: -150,
            pricePerUnit: 2000,
            priceUnit: 'BAG',
          },
        ],
      },
      {
        id: 'sub-earliest',
        entrySource: 'SUBMISSION',
        documentNumber: 'SUB-000001',
        reversalOfDocumentNumber: null,
        warehouseId: 'wh-1',
        warehouseName: 'A_Warehouse',
        warehouseCode: 'WH-001',
        transactionType: 'INWARD',
        status: 'APPROVED',
        transactionDate: '2026-12-15',
        createdAt: '2026-12-15T08:00:00.000Z',
        actorUserId: 'u-2',
        actorRole: 'EMPLOYEE',
        actorName: 'harsh',
        actorEmployeeCode: 'EMP-0001',
        referenceNumber: 'REF-1',
        vehicleNumber: 'MH12AB1234',
        senderName: 'Farm X',
        senderCity: 'Nashik',
        receiverName: null,
        receiverCity: null,
        supplierName: 'Farm X',
        customerName: null,
        notes: 'Good batch',
        rejectionReason: null,
        items: [
          {
            id: 'i-soy-in',
            commodityId: 'c-soy',
            commodityName: 'Soyabean',
            entryType: 'INWARD',
            direction: 1,
            enteredQuantity: 2,
            enteredUnit: 'METRIC_TONNE',
            bagWeightKg: null,
            quantityKg: 2000,
            signedQuantityKg: 2000,
            pricePerUnit: 50000,
            priceUnit: 'METRIC_TONNE',
          },
        ],
      },
    ],
  });

  const unifiedSheet = unifiedWorkbook.getWorksheet(1);
  assert.ok(unifiedSheet);
  assert.equal(unifiedWorkbook.model.media.length > 0, true);
  assert.equal(unifiedSheet.getCell('C1').value, 'Commodity Stock Transaction Report');

  // Table header is row 9, Entry 1 (2026-12-15) row 10, Entry 2 (2026-12-16) row 11, Total row 12
  assert.equal(unifiedSheet.getRow(9).getCell(1).value, 'Sr. No.');
  assert.equal(unifiedSheet.getRow(10).getCell(1).value, 1);
  assert.match(String(unifiedSheet.getRow(10).getCell(5).value), /harsh \(Employee · EMP-0001\)/);
  assert.equal(unifiedSheet.getRow(10).getCell(12).value, 2000);
  assert.equal(unifiedSheet.getRow(10).getCell(13).value, 'Not provided');
  assert.equal(unifiedSheet.getRow(10).getCell(15).value, 2000);
  assert.equal(unifiedSheet.getRow(10).getCell(21).value, 'MH12AB1234');

  assert.equal(unifiedSheet.getRow(11).getCell(1).value, 2);
  assert.match(String(unifiedSheet.getRow(11).getCell(5).value), /Harshwardhan \(Owner\)/);
  assert.equal(/Admin/i.test(String(unifiedSheet.getRow(11).getCell(5).value)), false);
  assert.equal(unifiedSheet.getRow(11).getCell(7).value, 'Soyabean');

  assert.equal(unifiedSheet.getRow(12).getCell(1).value, 'Total');
  assert.equal(unifiedSheet.getRow(12).getCell(17).value, 1700);
  assert.equal(unifiedSheet.getRow(12).getCell(20).value, 118000);

  const whWorkbook = buildWarehouseStockHistoryExcelWorkbook({
    businessName: 'Kishor_Agro',
    warehouseName: 'A_Warehouse',
    warehouseCode: 'WH-001',
    filterLabels: ['Direction: INWARD'],
    generatedAt: '2026-12-17T12:00:00.000Z',
    transactions: [
      {
        id: 'tx-1',
        documentNumber: 'STK-000001',
        transactionType: 'INWARD',
        status: 'POSTED',
        transactionDate: '2026-12-15',
        referenceNumber: 'REF-10',
        vehicleNumber: 'MH14AA1111',
        supplierName: 'Farm Z',
        customerName: null,
        createdAt: '2026-12-15T10:00:00.000Z',
        actorUserId: 'u-1',
        actorRole: 'OWNER_ADMIN',
        actorName: 'Harshwardhan',
        reversalOfDocumentNumber: null,
        entries: [
          {
            id: 'e-1',
            commodityId: 'c-1',
            commodityName: 'Toor_Daal',
            entryType: 'INWARD',
            direction: 1,
            enteredQuantity: 10,
            enteredUnit: 'QUINTAL',
            bagWeightKg: null,
            estimatedWeightKg: 1000,
            actualWeight: 9.85,
            actualWeightUnit: 'QUINTAL',
            actualWeightKg: 985,
            effectiveWeightKg: 985,
            quantityKg: 985,
          },
        ],
      },
    ],
  });

  const whSheet = whWorkbook.getWorksheet('Warehouse Stock History');
  assert.ok(whSheet);
  assert.equal(whSheet.getCell('C1').value, 'Warehouse Stock Transaction Report');
  assert.equal(whSheet.getRow(9).getCell(1).value, 'Sr. No.');
  assert.equal(whSheet.getRow(10).getCell(1).value, 1);
  assert.match(String(whSheet.getRow(10).getCell(5).value), /Harshwardhan \(Owner\)/);
  assert.equal(whSheet.getRow(10).getCell(12).value, 1000);
  assert.equal(whSheet.getRow(10).getCell(13).value, 9.85);
  assert.equal(whSheet.getRow(10).getCell(14).value, 'QUINTAL');
  assert.equal(whSheet.getRow(10).getCell(15).value, 985);
  assert.equal(whSheet.getRow(10).getCell(18).value, 'MH14AA1111');
  assert.equal(whSheet.getRow(11).getCell(1).value, 'Total');
  assert.equal(whSheet.getRow(11).getCell(17).value, 985);
});
