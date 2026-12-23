import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCompletedPeriodWindowForTriggerDate,
  enumerateDueScheduledPeriods,
  getScheduleInfo,
  getScheduledFrequenciesForIstMinute,
  istDateTimeToUtc,
  parseReportSlug,
} from '../src/lib/stock-reports-schedule.js';
import { buildReportSnapshotFromContext } from '../src/lib/stock-reports-builder.js';
import {
  buildStockReportExcelWorkbook,
  buildStockReportPdfDefinition,
} from '../src/lib/stock-reports-export.js';

test('IST cron trigger matcher fires at exact Daily 12:00 AM, Weekly Sun 12:30 AM, Monthly 1st 1:00 AM, and Yearly Jan 1 2:00 AM IST', () => {
  // Regular weekday midnight IST (Thu Dec 17 2026 00:00 IST -> Dec 16 18:30Z)
  assert.deepEqual(
    getScheduledFrequenciesForIstMinute(istDateTimeToUtc(2026, 12, 17, 0, 0)),
    ['DAILY']
  );

  // Sunday 12:30 AM IST (Sun Dec 20 2026 00:30 IST)
  assert.deepEqual(
    getScheduledFrequenciesForIstMinute(istDateTimeToUtc(2026, 12, 20, 0, 30)),
    ['WEEKLY']
  );

  // 1st of month 1:00 AM IST (Tue Dec 01 2026 01:00 IST)
  assert.deepEqual(
    getScheduledFrequenciesForIstMinute(istDateTimeToUtc(2026, 12, 1, 1, 0)),
    ['MONTHLY']
  );

  // Jan 1st 2:00 AM IST (Fri Jan 01 2027 02:00 IST)
  assert.deepEqual(
    getScheduledFrequenciesForIstMinute(istDateTimeToUtc(2027, 1, 1, 2, 0)),
    ['YEARLY']
  );

  // Non-scheduled minute
  assert.deepEqual(
    getScheduledFrequenciesForIstMinute(istDateTimeToUtc(2026, 12, 17, 14, 15)),
    []
  );
});

test('Period windows enforce exact IST date ranges and schedule cutoffs', () => {
  const daily = buildCompletedPeriodWindowForTriggerDate('DAILY', '2026-12-17');
  assert.equal(daily.periodStartDate, '2026-12-16');
  assert.equal(daily.periodEndDate, '2026-12-16');
  assert.equal(daily.scheduledForUtc.toISOString(), istDateTimeToUtc(2026, 12, 17, 0, 0).toISOString());

  const weekly = buildCompletedPeriodWindowForTriggerDate('WEEKLY', '2026-12-20');
  assert.equal(weekly.periodStartDate, '2026-12-13');
  assert.equal(weekly.periodEndDate, '2026-12-19');
  assert.equal(weekly.scheduledForUtc.toISOString(), istDateTimeToUtc(2026, 12, 20, 0, 30).toISOString());

  const monthly = buildCompletedPeriodWindowForTriggerDate('MONTHLY', '2026-12-01');
  assert.equal(monthly.periodStartDate, '2026-11-01');
  assert.equal(monthly.periodEndDate, '2026-11-30');
  assert.equal(monthly.scheduledForUtc.toISOString(), istDateTimeToUtc(2026, 12, 1, 1, 0).toISOString());

  const yearly = buildCompletedPeriodWindowForTriggerDate('YEARLY', '2026-01-01');
  assert.equal(yearly.periodStartDate, '2025-01-01');
  assert.equal(yearly.periodEndDate, '2025-12-31');
  assert.equal(yearly.scheduledForUtc.toISOString(), istDateTimeToUtc(2026, 1, 1, 2, 0).toISOString());

  assert.deepEqual(parseReportSlug('WEEKLY--2026-12-13_2026-12-19'), {
    reportType: 'WEEKLY',
    periodKey: '2026-12-13_2026-12-19',
  });
});

test('enumerateDueScheduledPeriods only returns reports whose IST schedule cutoff has arrived', () => {
  const businessCreated = istDateTimeToUtc(2026, 12, 15, 10, 0);
  const nowBeforeMidnight = istDateTimeToUtc(2026, 12, 16, 23, 55);
  // Dec 15 day finished at Dec 16 00:00 IST -> due; Dec 16 not yet finished
  const dailyBefore = enumerateDueScheduledPeriods('DAILY', businessCreated, nowBeforeMidnight);
  assert.deepEqual(dailyBefore.map((w) => w.periodKey), ['2026-12-15']);

  const nowAfterMidnight = istDateTimeToUtc(2026, 12, 17, 0, 5);
  const dailyAfter = enumerateDueScheduledPeriods('DAILY', businessCreated, nowAfterMidnight);
  assert.deepEqual(dailyAfter.map((w) => w.periodKey), ['2026-12-16', '2026-12-15']);

  const weeklySchedule = getScheduleInfo('WEEKLY', nowAfterMidnight);
  assert.equal(weeklySchedule.cronLabel, 'Every Sunday at 12:30 AM IST');
});

test('buildReportSnapshotFromContext separates approved movements from direct entries and computes closing stock accurately', () => {
  const whId = '11111111-1111-4111-8111-111111111111';
  const commId = '22222222-2222-4222-8222-222222222222';
  const empId = '33333333-3333-4333-8333-333333333333';
  const ownerId = '44444444-4444-4444-8444-444444444444';

  const context = {
    businessId: 'biz-1',
    businessName: 'Kishor_Agro',
    businessCreatedAt: istDateTimeToUtc(2026, 12, 14, 9, 0),
    warehouses: new Map([[whId, { id: whId, name: 'Main Godown', code: 'WH-001', status: 'ACTIVE' }]]),
    commodities: new Map([[commId, { id: commId, name: 'Soyabean', isActive: true }]]),
    assignedPairs: [{ warehouseId: whId, commodityId: commId }],
    transactions: [
      // Prior day opening / inward stock (+500 kg)
      {
        id: 'tx-prev',
        warehouse_id: whId,
        document_number: 'STK-000001',
        transaction_type: 'INWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-15',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: 'Farm A',
        sender_city: 'Latur',
        receiver_name: null,
        receiver_city: null,
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 15, 11, 0).toISOString(),
      },
      // Approved employee inward (+2000 kg) on Dec 16
      {
        id: 'tx-approved',
        warehouse_id: whId,
        document_number: 'STK-000002',
        transaction_type: 'INWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-16',
        reference_number: 'REF-1',
        notes: null,
        vehicle_number: 'MH12XY9999',
        sender_name: 'Mandi B',
        sender_city: 'Pune',
        receiver_name: null,
        receiver_city: null,
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 16, 14, 0).toISOString(),
      },
      // Owner direct outward (-300 kg) on Dec 16
      {
        id: 'tx-direct',
        warehouse_id: whId,
        document_number: 'STK-000003',
        transaction_type: 'OUTWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-16',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: null,
        sender_city: null,
        receiver_name: 'Mill C',
        receiver_city: 'Nashik',
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 16, 19, 30).toISOString(),
      },
      // Next day Dec 17 entry (+1000 kg) must NOT leak into Dec 16 midnight report
      {
        id: 'tx-next',
        warehouse_id: whId,
        document_number: 'STK-000004',
        transaction_type: 'INWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-17',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: 'Farm D',
        sender_city: 'Akola',
        receiver_name: null,
        receiver_city: null,
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 17, 0, 5).toISOString(),
      },
    ],
    entriesByTx: new Map([
      [
        'tx-prev',
        [
          {
            id: 'e1',
            transaction_id: 'tx-prev',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'INWARD' as const,
            direction: 1 as const,
            entered_quantity: 5,
            entered_unit: 'QUINTAL' as const,
            bag_weight_kg: null,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 500,
            signed_quantity_kg: 500,
          },
        ],
      ],
      [
        'tx-approved',
        [
          {
            id: 'e2',
            transaction_id: 'tx-approved',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'INWARD' as const,
            direction: 1 as const,
            entered_quantity: 2,
            entered_unit: 'METRIC_TONNE' as const,
            bag_weight_kg: null,
            price_per_unit: 52000,
            price_unit: 'METRIC_TONNE' as const,
            quantity_kg: 2000,
            signed_quantity_kg: 2000,
          },
        ],
      ],
      [
        'tx-direct',
        [
          {
            id: 'e3',
            transaction_id: 'tx-direct',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'OUTWARD' as const,
            direction: -1 as const,
            entered_quantity: 10,
            entered_unit: 'BAG' as const,
            bag_weight_kg: 30,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 300,
            signed_quantity_kg: -300,
          },
        ],
      ],
      [
        'tx-next',
        [
          {
            id: 'e4',
            transaction_id: 'tx-next',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'INWARD' as const,
            direction: 1 as const,
            entered_quantity: 1,
            entered_unit: 'METRIC_TONNE' as const,
            bag_weight_kg: null,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 1000,
            signed_quantity_kg: 1000,
          },
        ],
      ],
    ]),
    approvedSubmissionsByTx: new Map([
      [
        'tx-approved',
        {
          id: 'sub-1',
          approved_transaction_id: 'tx-approved',
          submitted_by: empId,
          submitted_at: istDateTimeToUtc(2026, 12, 16, 13, 15).toISOString(),
        },
      ],
    ]),
    actorsById: new Map([
      [empId, { role: 'EMPLOYEE' as const, name: 'Ramesh', employeeCode: 'EMP-001' }],
      [ownerId, { role: 'OWNER_ADMIN' as const, name: 'Harshwardhan', employeeCode: null }],
    ]),
  };

  const dailyWin = buildCompletedPeriodWindowForTriggerDate('DAILY', '2026-12-17');
  const report = buildReportSnapshotFromContext(context, dailyWin, 'SCHEDULED', dailyWin.scheduledForUtc);

  assert.equal(report.summary.approvedMovementCount, 1);
  assert.equal(report.summary.directEntryCount, 1);
  assert.equal(report.summary.openingTotalStockKg, 500);
  assert.equal(report.summary.totalInwardKg, 2000);
  assert.equal(report.summary.totalOutwardKg, 300);
  assert.equal(report.summary.netChangeKg, 1700);
  assert.equal(report.summary.closingTotalStockKg, 2200);
  assert.equal(report.movements.length, 2);
  assert.equal(report.movements[0].source, 'OWNER_DIRECT_ENTRY');
  assert.equal(report.movements[0].partyCity, 'Nashik');
  assert.equal(report.movements[1].source, 'APPROVED_MOVEMENT');
  assert.equal(report.movements[1].actorName, 'Ramesh');
  assert.equal(report.movements[1].actorEmployeeCode, 'EMP-001');
  assert.equal(report.movements[1].partyCity, 'Pune');
  assert.equal(report.movements[1].totalPrice, 104000);
  assert.equal(report.movements[1].items[0].lineTotalPrice, 104000);
  assert.ok(report.movements[1].submittedAtIst);
  assert.equal(report.warehouseBalances[0].closingStockKg, 2200);
  assert.equal(report.warehouseBalances[0].lastActorName, 'Harshwardhan');
  assert.equal(report.warehouseBalances[0].lastDocumentNumber, 'STK-000003');
  assert.equal(report.actorSummaries.length, 2);

  const pdfDef = buildStockReportPdfDefinition(report) as {
    content: Array<Record<string, unknown>>;
  };
  const headerColumns = pdfDef.content[0].columns as Array<Record<string, unknown>>;
  assert.equal(headerColumns.length, 3);
  assert.equal(headerColumns[1].text, 'Daily Stock Exchange & Total Stock Report');

  const movementsTableBlock = pdfDef.content[9] as {
    table: { dontBreakRows?: boolean; body: Array<Array<string | { text: string }>> };
  };
  assert.equal(movementsTableBlock.table.dontBreakRows, true);
  const rows = movementsTableBlock.table.body;
  const headerRow = rows[0].map((cell) => (typeof cell === 'string' ? cell : cell.text));
  assert.deepEqual(headerRow, [
    'Sr. No.',
    'Tx Date & Posted',
    'Entered By & Warehouse',
    'Commodity & Weight Details',
    'Pricing & Value (INR)',
    'Vehicle Number',
    'Party, Ref & Notes',
  ]);
  assert.equal(headerRow.some((h) => /IST/i.test(h)), false);
  assert.equal(headerRow.some((h) => /Document|Source/i.test(h)), false);

  // Earliest entry (tx-approved at 14:00) comes first with Sr. No. 1, latest (tx-direct at 19:30) second with Sr. No. 2
  assert.equal(rows[1][0], '1');
  assert.match(String(rows[1][2]), /Ramesh \(Employee · EMP-001\)/);
  assert.equal(rows[1][5], 'MH12XY9999');
  assert.equal(/IST/i.test(String(rows[1][1])), false);

  assert.equal(rows[2][0], '2');
  assert.match(String(rows[2][2]), /Harshwardhan \(Owner\)/);
  assert.equal(/Admin/i.test(String(rows[2][2])), false);
  assert.equal(rows[2][5], '—');

  // Last row is the aggregate row
  const aggregateRow = rows[rows.length - 1];
  const aggFirst = typeof aggregateRow[0] === 'string' ? aggregateRow[0] : aggregateRow[0].text;
  const aggWeight = typeof aggregateRow[3] === 'string' ? aggregateRow[3] : aggregateRow[3].text;
  const aggValue = typeof aggregateRow[4] === 'string' ? aggregateRow[4] : aggregateRow[4].text;
  assert.equal(aggFirst, 'Total');
  assert.match(aggWeight, /Inward: \+2,000 kg/);
  assert.match(aggWeight, /Outward: -300 kg/);
  assert.match(aggWeight, /Net: \+1,700 kg/);
  assert.match(aggValue, /1,04,000\.00/);

  // Excel workbook matches branded style, chronological order, Sr. No., Owner label, no IST, and Total footers
  const workbook = buildStockReportExcelWorkbook(report);
  const summarySheet = workbook.getWorksheet('Summary & Current Stock');
  const movementsSheet = workbook.getWorksheet('Stock Movements');
  assert.ok(summarySheet);
  assert.ok(movementsSheet);
  assert.equal(workbook.model.media.length > 0, true);
  assert.equal(summarySheet.getCell('C1').value, 'Daily Stock Exchange & Total Stock Report');
  assert.equal(movementsSheet.getCell('C1').value, 'Daily Stock Exchange — Movements Detail');

  const movementHeaderRow = movementsSheet.getRow(9);
  const movementHeaders = (movementHeaderRow.values as Array<string | undefined>).slice(1);
  assert.equal(movementHeaders[0], 'Sr. No.');
  assert.equal(movementHeaders.includes('Vehicle Number'), true);
  assert.equal(movementHeaders.some((h) => /IST/i.test(String(h || ''))), false);

  // Earliest entry (tx-approved by Ramesh) is Row 10 with Sr. No. 1; latest (tx-direct by Harshwardhan) is Row 11 with Sr. No. 2
  const firstMvRow = movementsSheet.getRow(10);
  const secondMvRow = movementsSheet.getRow(11);
  assert.equal(firstMvRow.getCell(1).value, 1);
  assert.match(String(firstMvRow.getCell(6).value), /Ramesh \(Employee · EMP-001\)/);
  assert.equal(firstMvRow.getCell(13).value, 2000);
  assert.equal(firstMvRow.getCell(14).value, 'Not provided');
  assert.equal(firstMvRow.getCell(16).value, 2000);
  assert.equal(firstMvRow.getCell(22).value, 'MH12XY9999');
  assert.equal(secondMvRow.getCell(1).value, 2);
  assert.match(String(secondMvRow.getCell(6).value), /Harshwardhan \(Owner\)/);
  assert.equal(/Admin/i.test(String(secondMvRow.getCell(6).value)), false);

  const mvTotalRow = movementsSheet.getRow(12);
  assert.equal(mvTotalRow.getCell(1).value, 'Total');
  assert.equal(mvTotalRow.getCell(18).value, 1700);
  assert.equal(mvTotalRow.getCell(21).value, 104000);
});

test('buildReportSnapshotFromContext preserves Estimated Weight and Actual Weight independently while driving totals via Effective Weight', () => {
  const whId = '11111111-1111-4111-8111-111111111111';
  const commId = '22222222-2222-4222-8222-222222222222';
  const ownerId = '44444444-4444-4444-8444-444444444444';

  const context = {
    businessId: 'biz-1',
    businessName: 'Kishor_Agro',
    businessCreatedAt: istDateTimeToUtc(2026, 12, 15, 9, 0),
    warehouses: new Map([[whId, { id: whId, name: 'Main WH', code: 'WH-001', status: 'ACTIVE' }]]),
    commodities: new Map([[commId, { id: commId, name: 'Soyabean', isActive: true }]]),
    assignedPairs: [{ warehouseId: whId, commodityId: commId }],
    transactions: [
      {
        id: 'tx-in-tonne',
        warehouse_id: whId,
        document_number: 'STK-000010',
        transaction_type: 'INWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-16',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: 'Farm A',
        sender_city: 'Pune',
        receiver_name: null,
        receiver_city: null,
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 16, 10, 0).toISOString(),
      },
      {
        id: 'tx-in-est-only',
        warehouse_id: whId,
        document_number: 'STK-000011',
        transaction_type: 'INWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-16',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: 'Farm B',
        sender_city: 'Pune',
        receiver_name: null,
        receiver_city: null,
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 16, 12, 0).toISOString(),
      },
      {
        id: 'tx-out-quintal',
        warehouse_id: whId,
        document_number: 'STK-000012',
        transaction_type: 'OUTWARD' as const,
        status: 'POSTED' as const,
        transaction_date: '2026-12-16',
        reference_number: null,
        notes: null,
        vehicle_number: null,
        sender_name: null,
        sender_city: null,
        receiver_name: 'Mill B',
        receiver_city: 'Nashik',
        reverses_transaction_id: null,
        created_by: ownerId,
        created_at: istDateTimeToUtc(2026, 12, 16, 15, 0).toISOString(),
      },
    ],
    entriesByTx: new Map([
      [
        'tx-in-tonne',
        [
          {
            id: 'e10',
            transaction_id: 'tx-in-tonne',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'INWARD' as const,
            direction: 1 as const,
            entered_quantity: 40,
            entered_unit: 'BAG' as const,
            bag_weight_kg: 50,
            estimated_weight_kg: 2000,
            actual_weight: 1.945,
            actual_weight_unit: 'METRIC_TONNE' as const,
            actual_weight_kg: 1945,
            effective_weight_kg: 1945,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 1945,
            signed_quantity_kg: 1945,
          },
        ],
      ],
      [
        'tx-in-est-only',
        [
          {
            id: 'e11',
            transaction_id: 'tx-in-est-only',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'INWARD' as const,
            direction: 1 as const,
            entered_quantity: 10,
            entered_unit: 'BAG' as const,
            bag_weight_kg: 50,
            estimated_weight_kg: 500,
            actual_weight: null,
            actual_weight_unit: null,
            actual_weight_kg: null,
            effective_weight_kg: 500,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 500,
            signed_quantity_kg: 500,
          },
        ],
      ],
      [
        'tx-out-quintal',
        [
          {
            id: 'e12',
            transaction_id: 'tx-out-quintal',
            warehouse_id: whId,
            commodity_id: commId,
            entry_type: 'OUTWARD' as const,
            direction: -1 as const,
            entered_quantity: 10,
            entered_unit: 'BAG' as const,
            bag_weight_kg: 50,
            estimated_weight_kg: 500,
            actual_weight: 4.9,
            actual_weight_unit: 'QUINTAL' as const,
            actual_weight_kg: 490,
            effective_weight_kg: 490,
            price_per_unit: null,
            price_unit: null,
            quantity_kg: 490,
            signed_quantity_kg: -490,
          },
        ],
      ],
    ]),
    approvedSubmissionsByTx: new Map(),
    actorsById: new Map([[ownerId, { role: 'OWNER_ADMIN' as const, name: 'Owner', employeeCode: null }]]),
  };

  const dailyWin = buildCompletedPeriodWindowForTriggerDate('DAILY', '2026-12-17');
  const report = buildReportSnapshotFromContext(context, dailyWin, 'MANUAL', dailyWin.scheduledForUtc);

  assert.equal(report.summary.totalInwardKg, 2445);
  assert.equal(report.summary.totalOutwardKg, 490);
  assert.equal(report.summary.closingTotalStockKg, 1955);

  const firstPosted = report.movements.find((m) => m.transactionId === 'tx-in-tonne')!;
  assert.equal(firstPosted.items[0].estimatedWeightKg, 2000);
  assert.equal(firstPosted.items[0].actualWeight, 1.945);
  assert.equal(firstPosted.items[0].actualWeightUnit, 'METRIC_TONNE');
  assert.equal(firstPosted.items[0].actualWeightKg, 1945);
  assert.equal(firstPosted.items[0].effectiveWeightKg, 1945);

  const fallbackPosted = report.movements.find((m) => m.transactionId === 'tx-in-est-only')!;
  assert.equal(fallbackPosted.items[0].estimatedWeightKg, 500);
  assert.equal(fallbackPosted.items[0].actualWeight, null);
  assert.equal(fallbackPosted.items[0].actualWeightUnit, null);
  assert.equal(fallbackPosted.items[0].actualWeightKg, null);
  assert.equal(fallbackPosted.items[0].effectiveWeightKg, 500);
});
