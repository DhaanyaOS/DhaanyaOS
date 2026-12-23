import { Response } from 'express';
import ExcelJS from 'exceljs';
import type { TDocumentDefinitions, TableCell } from 'pdfmake/interfaces.js';
import { StockReportDetail } from './stock-reports-builder.js';
import {
  addBrandedExcelHeader,
  addExcelKpiStrip,
  addExcelSectionTitle,
  addStyledTableHeaderRow,
  configureLandscapeSheet,
  createBrandedWorkbook,
  EXCEL_COLORS,
  EXCEL_NUM_FMTS,
  setExcelContentDisposition,
  styleDataRow,
  styleTotalFooterRow,
} from './excel-brand.js';
import {
  buildBrandHeaderSection,
  buildNestedItemsTableCell,
  formatActorDisplay,
  formatInr,
  formatKgTonnes,
  pdfPrinter,
  SHARED_PDF_STYLES,
  stripIstSuffix,
} from './pdf-brand.js';
import { computeEffectiveWeightKg, normalizeActualWeightUnit } from './stock-weights.js';

function sanitizeFilenameSegment(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'business'
  );
}

function getReportExportFilename(
  report: StockReportDetail,
  format: 'xlsx' | 'pdf'
): string {
  const bizSlug = sanitizeFilenameSegment(report.businessName);
  const typeSlug = report.reportType.toLowerCase();
  const periodSlug = sanitizeFilenameSegment(report.periodKey);
  return `${bizSlug}-${typeSlug}-stock-report-${periodSlug}.${format}`;
}

function setReportExportDisposition(
  res: Response,
  report: StockReportDetail,
  format: 'xlsx' | 'pdf'
): void {
  const filename = getReportExportFilename(report, format);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
}

function formatReportSourceStatus(source: string, status: string): string {
  if (status === 'REVERSED' || source === 'REVERSAL') return 'Reversed';
  if (source === 'APPROVED_MOVEMENT') return 'Approved';
  return 'Posted (Direct)';
}

function formatReportTypeName(reportType: StockReportDetail['reportType']): string {
  return `${reportType.charAt(0)}${reportType.slice(1).toLowerCase()}`;
}

/**
 * Builds the DhaanyaOS-branded multi-sheet Excel workbook for Stock Reports:
 *   1) Summary & Current Stock (Wordmark header, 6-KPI strip, Warehouse/Commodity balances + Total, User breakdown + Total)
 *   2) Stock Movements (Chronological earliest-to-latest, Sr. No., separate Vehicle Number, multi-item grouping, Total footer)
 */
export function buildStockReportExcelWorkbook(report: StockReportDetail): ExcelJS.Workbook {
  const workbook = createBrandedWorkbook();
  const reportTypeName = formatReportTypeName(report.reportType);

  // Sheet 1: Summary & Current Stock
  const summarySheet = workbook.addWorksheet('Summary & Current Stock');
  const summaryTotalCols = 10;
  summarySheet.columns = [
    { key: 'warehouse', width: 24 },
    { key: 'code', width: 13 },
    { key: 'commodity', width: 22 },
    { key: 'opening', width: 16, style: { numFmt: EXCEL_NUM_FMTS.qty } },
    { key: 'inward', width: 16, style: { numFmt: EXCEL_NUM_FMTS.qty } },
    { key: 'outward', width: 16, style: { numFmt: EXCEL_NUM_FMTS.qty } },
    { key: 'net', width: 16, style: { numFmt: EXCEL_NUM_FMTS.signedQty } },
    { key: 'closingKg', width: 18, style: { numFmt: EXCEL_NUM_FMTS.qty } },
    { key: 'closingT', width: 16, style: { numFmt: EXCEL_NUM_FMTS.tonnes } },
    { key: 'lastMovedBy', width: 38 },
  ];

  let nextRow = addBrandedExcelHeader(workbook, summarySheet, {
    title: `${reportTypeName} Stock Exchange & Total Stock Report`,
    totalCols: summaryTotalCols,
    logoColSpan: 2,
    metaRows: [
      [
        { label: 'Business', value: report.businessName },
        {
          label: 'Period',
          value: `${report.periodLabel} (${report.periodStartDate} to ${report.periodEndDate})`,
        },
      ],
      [
        { label: 'Report Generated', value: stripIstSuffix(report.generatedAtIst) },
        { label: 'Scheduled Window', value: stripIstSuffix(report.scheduledForIst) },
        { label: 'Trigger', value: report.triggerSource },
      ],
    ],
  });

  nextRow = addExcelKpiStrip(summarySheet, nextRow, summaryTotalCols, [
    {
      label: 'Approved Movements',
      value: report.summary.approvedMovementCount,
      numFmt: EXCEL_NUM_FMTS.integer,
    },
    {
      label: 'Owner Direct Entries',
      value: report.summary.directEntryCount,
      numFmt: EXCEL_NUM_FMTS.integer,
    },
    {
      label: 'Period Inward',
      value: formatKgTonnes(report.summary.totalInwardKg),
      colorArgb: EXCEL_COLORS.inwardGreen,
    },
    {
      label: 'Period Outward',
      value: formatKgTonnes(report.summary.totalOutwardKg),
      colorArgb: EXCEL_COLORS.outwardRed,
    },
    {
      label: 'Net Exchange',
      value: formatKgTonnes(report.summary.netChangeKg),
    },
    {
      label: 'Current Stock After Changes',
      value: formatKgTonnes(report.summary.closingTotalStockKg),
      colorArgb: EXCEL_COLORS.brandNavy,
    },
  ]);

  nextRow = addExcelSectionTitle(
    summarySheet,
    nextRow,
    summaryTotalCols,
    'Current Stock After Changes (Warehouse, Commodity & Last Movement By)'
  );

  addStyledTableHeaderRow(
    summarySheet,
    nextRow,
    [
      'Warehouse',
      'Code',
      'Commodity',
      'Opening (kg)',
      'Period Inward (kg)',
      'Period Outward (kg)',
      'Net Change (kg)',
      'Current Stock (kg)',
      'Current Stock (T)',
      'Last Movement By',
    ],
    [4, 5, 6, 7, 8, 9]
  );
  nextRow += 1;

  let sumOpening = 0;
  let sumBalInward = 0;
  let sumBalOutward = 0;
  let sumBalNet = 0;
  let sumClosing = 0;

  if (report.warehouseBalances.length === 0) {
    const emptyRow = summarySheet.getRow(nextRow);
    emptyRow.getCell(1).value = 'No warehouse commodity balances recorded yet.';
    summarySheet.mergeCells(nextRow, 1, nextRow, summaryTotalCols);
    styleDataRow(emptyRow, summaryTotalCols, { isEntryEnd: true });
    nextRow += 1;
  } else {
    report.warehouseBalances.forEach((row, index) => {
      sumOpening += row.openingStockKg;
      sumBalInward += row.periodInwardKg;
      sumBalOutward += row.periodOutwardKg;
      sumBalNet += row.netChangeKg;
      sumClosing += row.closingStockKg;

      const lastMovedText = row.lastActorName
        ? `${formatActorDisplay(row.lastActorName, row.lastActorRole, row.lastActorEmployeeCode, 'Owner')}${row.lastMovedAtIst ? ` · ${stripIstSuffix(row.lastMovedAtIst)}` : ''}`
        : 'No recorded movements';

      const excelRow = summarySheet.getRow(nextRow);
      excelRow.values = [
        row.warehouseName,
        row.warehouseCode,
        row.commodityName,
        row.openingStockKg,
        row.periodInwardKg,
        row.periodOutwardKg,
        row.netChangeKg,
        row.closingStockKg,
        Math.round((row.closingStockKg / 1000) * 1000) / 1000,
        lastMovedText,
      ];
      excelRow.height = 22;
      styleDataRow(excelRow, summaryTotalCols, {
        zebra: index % 2 === 1,
        isEntryEnd: true,
        rightAlignedCols: [4, 5, 6, 7, 8, 9],
      });
      excelRow.getCell(4).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(5).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(6).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(7).numFmt = EXCEL_NUM_FMTS.signedQty;
      excelRow.getCell(8).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(9).numFmt = EXCEL_NUM_FMTS.tonnes;
      nextRow += 1;
    });

    const balTotalRow = summarySheet.getRow(nextRow);
    balTotalRow.values = [
      'Total',
      '',
      `${report.warehouseBalances.length} balances`,
      sumOpening,
      sumBalInward,
      sumBalOutward,
      sumBalNet,
      sumClosing,
      Math.round((sumClosing / 1000) * 1000) / 1000,
      '',
    ];
    styleTotalFooterRow(balTotalRow, summaryTotalCols, [4, 5, 6, 7, 8, 9]);
    balTotalRow.getCell(4).numFmt = EXCEL_NUM_FMTS.qty;
    balTotalRow.getCell(5).numFmt = EXCEL_NUM_FMTS.qty;
    balTotalRow.getCell(6).numFmt = EXCEL_NUM_FMTS.qty;
    balTotalRow.getCell(7).numFmt = EXCEL_NUM_FMTS.signedQty;
    balTotalRow.getCell(8).numFmt = EXCEL_NUM_FMTS.qty;
    balTotalRow.getCell(9).numFmt = EXCEL_NUM_FMTS.tonnes;
    nextRow += 1;
  }

  summarySheet.getRow(nextRow).height = 12;
  nextRow += 1;

  const actorCols = 9;
  nextRow = addExcelSectionTitle(
    summarySheet,
    nextRow,
    actorCols,
    'Stock Movements by User (Entered / Submitted By)'
  );

  addStyledTableHeaderRow(
    summarySheet,
    nextRow,
    [
      'Entered By',
      'Role',
      'Employee Code',
      'Approved Movements',
      'Owner Direct Entries',
      'Reversals',
      'Total Inward (kg)',
      'Total Outward (kg)',
      'Net Exchange (kg)',
    ],
    [4, 5, 6, 7, 8, 9]
  );
  nextRow += 1;

  const actorSummaries = report.actorSummaries || [];
  if (actorSummaries.length === 0) {
    const emptyActorRow = summarySheet.getRow(nextRow);
    emptyActorRow.getCell(1).value = 'No stock movements recorded during this period.';
    summarySheet.mergeCells(nextRow, 1, nextRow, actorCols);
    styleDataRow(emptyActorRow, actorCols, { isEntryEnd: true });
    nextRow += 1;
  } else {
    let sumActorApproved = 0;
    let sumActorDirect = 0;
    let sumActorReversal = 0;
    let sumActorInward = 0;
    let sumActorOutward = 0;
    let sumActorNet = 0;

    actorSummaries.forEach((actor, index) => {
      sumActorApproved += actor.approvedMovementCount;
      sumActorDirect += actor.directEntryCount;
      sumActorReversal += actor.reversalCount;
      sumActorInward += actor.totalInwardKg;
      sumActorOutward += actor.totalOutwardKg;
      sumActorNet += actor.netChangeKg;

      const excelRow = summarySheet.getRow(nextRow);
      excelRow.values = [
        actor.actorName,
        actor.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner',
        actor.employeeCode || '—',
        actor.approvedMovementCount,
        actor.directEntryCount,
        actor.reversalCount,
        actor.totalInwardKg,
        actor.totalOutwardKg,
        actor.netChangeKg,
      ];
      excelRow.height = 22;
      styleDataRow(excelRow, actorCols, {
        zebra: index % 2 === 1,
        isEntryEnd: true,
        rightAlignedCols: [4, 5, 6, 7, 8, 9],
      });
      excelRow.getCell(4).numFmt = EXCEL_NUM_FMTS.integer;
      excelRow.getCell(5).numFmt = EXCEL_NUM_FMTS.integer;
      excelRow.getCell(6).numFmt = EXCEL_NUM_FMTS.integer;
      excelRow.getCell(7).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(8).numFmt = EXCEL_NUM_FMTS.qty;
      excelRow.getCell(9).numFmt = EXCEL_NUM_FMTS.signedQty;
      nextRow += 1;
    });

    const actorTotalRow = summarySheet.getRow(nextRow);
    actorTotalRow.values = [
      'Total',
      `${actorSummaries.length} users`,
      '',
      sumActorApproved,
      sumActorDirect,
      sumActorReversal,
      sumActorInward,
      sumActorOutward,
      sumActorNet,
    ];
    styleTotalFooterRow(actorTotalRow, actorCols, [4, 5, 6, 7, 8, 9]);
    actorTotalRow.getCell(4).numFmt = EXCEL_NUM_FMTS.integer;
    actorTotalRow.getCell(5).numFmt = EXCEL_NUM_FMTS.integer;
    actorTotalRow.getCell(6).numFmt = EXCEL_NUM_FMTS.integer;
    actorTotalRow.getCell(7).numFmt = EXCEL_NUM_FMTS.qty;
    actorTotalRow.getCell(8).numFmt = EXCEL_NUM_FMTS.qty;
    actorTotalRow.getCell(9).numFmt = EXCEL_NUM_FMTS.signedQty;
  }

  configureLandscapeSheet(summarySheet);

  // Sheet 2: Stock Movements (Earliest to Latest, Sr. No., Dedicated Vehicle Column, Branded Header & Footer)
  const movementsSheet = workbook.addWorksheet('Stock Movements');
  const movementHeaders = [
    'Sr. No.',
    'Tx Date',
    'Posted Time',
    'Submitted Time',
    'Status',
    'Entered By',
    'Warehouse',
    'Commodity',
    'Type',
    'Quantity',
    'Unit',
    'Bag Wt (kg)',
    'Est Wt (kg)',
    'Actual Wt',
    'Actual Unit',
    'Effective Wt (kg)',
    'Effective (T)',
    'Signed Effective (kg)',
    'Unit Price (INR)',
    'Price Unit',
    'Line Value (INR)',
    'Vehicle Number',
    'Party (Supplier / Customer)',
    'Reference & Notes',
  ];
  const mvTotalCols = movementHeaders.length;
  movementsSheet.columns = [
    { key: 'srNo', width: 10 },
    { key: 'txDate', width: 17 },
    { key: 'postedAt', width: 22 },
    { key: 'submittedAt', width: 22 },
    { key: 'status', width: 16 },
    { key: 'enteredBy', width: 28 },
    { key: 'warehouse', width: 24 },
    { key: 'commodity', width: 20 },
    { key: 'type', width: 13 },
    { key: 'qty', width: 12 },
    { key: 'unit', width: 14 },
    { key: 'bagWeight', width: 12 },
    { key: 'estKg', width: 14 },
    { key: 'actualWt', width: 14 },
    { key: 'actualUnit', width: 14 },
    { key: 'effKg', width: 16 },
    { key: 'effT', width: 13 },
    { key: 'signedKg', width: 18 },
    { key: 'pricePerUnit', width: 16 },
    { key: 'priceUnit', width: 13 },
    { key: 'lineValue', width: 17 },
    { key: 'vehicle', width: 16 },
    { key: 'party', width: 26 },
    { key: 'notes', width: 30 },
  ];

  // Sort earliest to latest entry (matching PDF)
  const sortedMovements = [...report.movements].sort((a, b) => {
    const diff = new Date(a.postedAtUtc).getTime() - new Date(b.postedAtUtc).getTime();
    if (diff !== 0) return diff;
    return a.documentNumber.localeCompare(b.documentNumber);
  });

  let aggApprovedCount = 0;
  let aggDirectCount = 0;
  let aggReversalCount = 0;
  let aggInwardKg = 0;
  let aggOutwardKg = 0;
  let aggNetKg = 0;
  let aggInwardValue = 0;
  let aggOutwardValue = 0;
  let aggTotalValue = 0;
  let hasAnyPrice = false;
  const distinctVehicles = new Set<string>();

  for (const mv of sortedMovements) {
    if (mv.source === 'APPROVED_MOVEMENT') aggApprovedCount += 1;
    else if (mv.source === 'OWNER_DIRECT_ENTRY') aggDirectCount += 1;
    else aggReversalCount += 1;

    if (mv.vehicleNumber && mv.vehicleNumber.trim()) {
      distinctVehicles.add(mv.vehicleNumber.trim());
    }

    for (const item of mv.items) {
      if (item.signedQuantityKg >= 0) aggInwardKg += item.signedQuantityKg;
      else aggOutwardKg += Math.abs(item.signedQuantityKg);
      aggNetKg += item.signedQuantityKg;

      if (item.lineTotalPrice !== null && Number.isFinite(item.lineTotalPrice)) {
        hasAnyPrice = true;
        aggTotalValue += item.lineTotalPrice;
        if (item.signedQuantityKg >= 0) aggInwardValue += item.lineTotalPrice;
        else aggOutwardValue += item.lineTotalPrice;
      }
    }
  }

  let mvNextRow = addBrandedExcelHeader(workbook, movementsSheet, {
    title: `${reportTypeName} Stock Exchange — Movements Detail`,
    totalCols: mvTotalCols,
    logoColSpan: 2,
    metaRows: [
      [
        { label: 'Business', value: report.businessName },
        {
          label: 'Period',
          value: `${report.periodLabel} (${report.periodStartDate} to ${report.periodEndDate})`,
        },
      ],
      [
        { label: 'Report Generated', value: stripIstSuffix(report.generatedAtIst) },
        { label: 'Total Entries', value: String(sortedMovements.length) },
        { label: 'Trigger', value: report.triggerSource },
      ],
    ],
  });

  mvNextRow = addExcelKpiStrip(movementsSheet, mvNextRow, mvTotalCols, [
    { label: 'Approved Movements', value: aggApprovedCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Owner Direct Entries', value: aggDirectCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Total Inward', value: formatKgTonnes(aggInwardKg), colorArgb: EXCEL_COLORS.inwardGreen },
    { label: 'Total Outward', value: formatKgTonnes(aggOutwardKg), colorArgb: EXCEL_COLORS.outwardRed },
    { label: 'Net Exchange', value: formatKgTonnes(aggNetKg) },
    {
      label: 'Total Value',
      value: hasAnyPrice ? formatInr(aggTotalValue) : '—',
      colorArgb: EXCEL_COLORS.brandNavy,
    },
  ]);

  mvNextRow = addExcelSectionTitle(
    movementsSheet,
    mvNextRow,
    mvTotalCols,
    'Approved Stock Movements & Owner Direct Stock Entries (Earliest to Latest)'
  );

  const mvHeaderRowNumber = mvNextRow;
  addStyledTableHeaderRow(
    movementsSheet,
    mvHeaderRowNumber,
    movementHeaders,
    [10, 12, 13, 14, 16, 17, 18, 19, 21]
  );
  mvNextRow += 1;

  if (sortedMovements.length === 0) {
    const emptyRow = movementsSheet.getRow(mvNextRow);
    emptyRow.getCell(1).value = 'No approved stock movements or owner direct entries recorded in this period.';
    movementsSheet.mergeCells(mvNextRow, 1, mvNextRow, mvTotalCols);
    styleDataRow(emptyRow, mvTotalCols, { isEntryEnd: true });
    mvNextRow += 1;
  } else {
    sortedMovements.forEach((mv, entryIndex) => {
      const items = mv.items.length > 0 ? mv.items : [null];
      const actorDisplay = formatActorDisplay(
        mv.actorName,
        mv.actorRole,
        mv.actorEmployeeCode,
        'Owner'
      );
      const warehouseDisplay = `${mv.warehouseName}${mv.warehouseCode ? ` (${mv.warehouseCode})` : ''}`;
      const statusLabel = formatReportSourceStatus(mv.source, mv.status);
      const partyPrefix =
        mv.supplierName || mv.transactionType === 'INWARD' ? 'Supplier' : 'Customer';
      const partyDisplay = mv.partyName
        ? `${partyPrefix}: ${mv.partyName}${mv.partyCity ? ` (${mv.partyCity})` : ''}`
        : '—';
      const refAndNotes = [
        mv.referenceNumber ? `Ref: ${mv.referenceNumber}` : null,
        mv.notes ? `Notes: ${mv.notes}` : null,
      ]
        .filter(Boolean)
        .join(' | ');

      items.forEach((item, itemIdx) => {
        const isLastItem = itemIdx === items.length - 1;
        const weights = item
          ? computeEffectiveWeightKg({
              enteredQuantity: item.enteredQuantity,
              enteredUnit: item.enteredUnit,
              bagWeightKg: item.bagWeightKg,
              actualWeight: item.actualWeight ?? null,
              actualWeightUnit: normalizeActualWeightUnit(item.actualWeightUnit),
              estimatedWeightKg: item.estimatedWeightKg ?? null,
              actualWeightKg: item.actualWeightKg ?? null,
              effectiveWeightKg: item.effectiveWeightKg ?? item.quantityKg,
            })
          : null;
        const signedKg = item?.signedQuantityKg ?? mv.netQuantityKg;
        const effKg = weights?.effectiveWeightKg ?? Math.abs(signedKg);

        const row = movementsSheet.getRow(mvNextRow);
        row.values = [
          entryIndex + 1,
          mv.transactionDate,
          stripIstSuffix(mv.postedAtIst),
          mv.submittedAtIst ? stripIstSuffix(mv.submittedAtIst) : '—',
          statusLabel,
          actorDisplay,
          warehouseDisplay,
          item?.commodityName || '—',
          mv.transactionType,
          item?.enteredQuantity ?? '',
          item?.enteredUnit || '',
          item?.bagWeightKg ?? '',
          weights ? weights.estimatedWeightKg : '',
          weights?.actualWeight ?? 'Not provided',
          weights?.actualWeightUnit ?? '',
          effKg,
          Math.round((effKg / 1000) * 1000) / 1000,
          signedKg,
          item?.pricePerUnit ?? '',
          item?.priceUnit || '',
          item?.lineTotalPrice ?? '',
          mv.vehicleNumber || '—',
          partyDisplay,
          refAndNotes || '—',
        ];
        row.height = 22;
        styleDataRow(row, mvTotalCols, {
          zebra: entryIndex % 2 === 1,
          isInternalItemBreak: !isLastItem,
          isEntryEnd: isLastItem,
          rightAlignedCols: [10, 12, 13, 14, 16, 17, 18, 19, 21],
          centerAlignedCols: [1],
        });

        row.getCell(1).numFmt = EXCEL_NUM_FMTS.integer;
        row.getCell(10).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(12).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(13).numFmt = EXCEL_NUM_FMTS.qty;
        if (weights?.actualWeight !== null && weights?.actualWeight !== undefined) {
          row.getCell(14).numFmt = EXCEL_NUM_FMTS.qty;
        }
        row.getCell(16).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(17).numFmt = EXCEL_NUM_FMTS.tonnes;
        row.getCell(18).numFmt = EXCEL_NUM_FMTS.signedQty;
        row.getCell(19).numFmt = EXCEL_NUM_FMTS.unitPrice;
        row.getCell(21).numFmt = EXCEL_NUM_FMTS.inr;

        row.getCell(9).font = {
          bold: true,
          size: 10,
          color: {
            argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed,
          },
        };
        row.getCell(18).font = {
          bold: true,
          size: 10,
          color: {
            argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed,
          },
        };

        mvNextRow += 1;
      });
    });

    const totalRow = movementsSheet.getRow(mvNextRow);
    const totalSummaryMeta = `Approved: ${aggApprovedCount} | Direct: ${aggDirectCount}${aggReversalCount > 0 ? ` | Reversed: ${aggReversalCount}` : ''}`;
    totalRow.values = [
      'Total',
      `${sortedMovements.length} entries`,
      totalSummaryMeta,
      '',
      '',
      '',
      '',
      `In: +${Math.round(aggInwardKg).toLocaleString('en-IN')} kg | Out: -${Math.round(aggOutwardKg).toLocaleString('en-IN')} kg`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      aggInwardKg + aggOutwardKg,
      Math.round(((aggInwardKg + aggOutwardKg) / 1000) * 1000) / 1000,
      aggNetKg,
      '',
      hasAnyPrice ? `In: ${formatInr(aggInwardValue)} | Out: ${formatInr(aggOutwardValue)}` : '',
      hasAnyPrice ? aggTotalValue : '',
      distinctVehicles.size > 0
        ? `${distinctVehicles.size} vehicle${distinctVehicles.size === 1 ? '' : 's'}`
        : '—',
      '',
      '',
    ];
    styleTotalFooterRow(totalRow, mvTotalCols, [10, 12, 13, 14, 16, 17, 18, 19, 21]);
    totalRow.getCell(16).numFmt = EXCEL_NUM_FMTS.qty;
    totalRow.getCell(17).numFmt = EXCEL_NUM_FMTS.tonnes;
    totalRow.getCell(18).numFmt = EXCEL_NUM_FMTS.signedQty;
    if (hasAnyPrice) {
      totalRow.getCell(21).numFmt = EXCEL_NUM_FMTS.inr;
    }
  }

  configureLandscapeSheet(movementsSheet, mvHeaderRowNumber);
  return workbook;
}

/**
 * Streams a DhaanyaOS-branded multi-sheet Excel workbook containing:
 *   1) Summary, Warehouse & Commodity Current Stock After Changes (with Last Movement By) + User Breakdown
 *   2) Approved Stock Movements & Owner Direct Stock Entries (chronological, Sr. No., dedicated Vehicle column, Total footer)
 */
export async function streamStockReportExcel(
  res: Response,
  report: StockReportDetail
): Promise<void> {
  const workbook = buildStockReportExcelWorkbook(report);
  setExcelContentDisposition(res, getReportExportFilename(report, 'xlsx'));
  await workbook.xlsx.write(res);
  res.end();
}

/**
 * Builds the pdfmake document definition for a DhaanyaOS-branded landscape A4 Stock Report.
 */
export function buildStockReportPdfDefinition(
  report: StockReportDetail
): TDocumentDefinitions {
  const balanceBody = [
    [
      'Warehouse',
      'Code',
      'Commodity',
      'Opening (kg)',
      'Inward (kg)',
      'Outward (kg)',
      'Net (kg)',
      'Current Stock (kg)',
      'Last Movement By',
    ],
    ...(report.warehouseBalances.length > 0
      ? report.warehouseBalances.map((b) => [
        b.warehouseName,
        b.warehouseCode,
        b.commodityName,
        b.openingStockKg.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
        b.periodInwardKg.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
        b.periodOutwardKg.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
        b.netChangeKg.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
        `${b.closingStockKg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} (${(b.closingStockKg / 1000).toFixed(3)} T)`,
        b.lastActorName
          ? `${formatActorDisplay(b.lastActorName, b.lastActorRole, b.lastActorEmployeeCode, 'Owner')}${b.lastDocumentNumber ? `\n${b.lastDocumentNumber}` : ''}${b.lastMovedAtIst ? ` · ${stripIstSuffix(b.lastMovedAtIst)}` : ''}`
          : '—',
      ])
      : [['No warehouse commodity balances recorded yet.', '', '', '', '', '', '', '', '']]),
  ];

  const actorSummaryBody = [
    [
      'Entered By',
      'Role / Emp Code',
      'Approved Movements',
      'Direct Entries',
      'Reversals',
      'Inward',
      'Outward',
      'Net Exchange',
    ],
    ...((report.actorSummaries || []).length > 0
      ? report.actorSummaries.map((a) => [
        a.actorName,
        `${a.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner'}${a.employeeCode ? ` (${a.employeeCode})` : ''}`,
        String(a.approvedMovementCount),
        String(a.directEntryCount),
        String(a.reversalCount),
        formatKgTonnes(a.totalInwardKg),
        formatKgTonnes(a.totalOutwardKg),
        formatKgTonnes(a.netChangeKg),
      ])
      : [['No stock movements recorded during this period.', '', '', '', '', '', '', '']]),
  ];

  // Sort earliest to latest entry
  const sortedMovements = [...report.movements].sort((a, b) => {
    const diff = new Date(a.postedAtUtc).getTime() - new Date(b.postedAtUtc).getTime();
    if (diff !== 0) return diff;
    return a.documentNumber.localeCompare(b.documentNumber);
  });

  let aggApprovedCount = 0;
  let aggDirectCount = 0;
  let aggReversalCount = 0;
  let aggInwardKg = 0;
  let aggOutwardKg = 0;
  let aggNetKg = 0;
  let aggInwardValue = 0;
  let aggOutwardValue = 0;
  let aggTotalValue = 0;
  let hasAnyPrice = false;
  const distinctVehicles = new Set<string>();

  for (const mv of sortedMovements) {
    if (mv.source === 'APPROVED_MOVEMENT') aggApprovedCount += 1;
    else if (mv.source === 'OWNER_DIRECT_ENTRY') aggDirectCount += 1;
    else aggReversalCount += 1;

    if (mv.vehicleNumber && mv.vehicleNumber.trim()) {
      distinctVehicles.add(mv.vehicleNumber.trim());
    }

    for (const item of mv.items) {
      if (item.signedQuantityKg >= 0) {
        aggInwardKg += item.signedQuantityKg;
      } else {
        aggOutwardKg += Math.abs(item.signedQuantityKg);
      }
      aggNetKg += item.signedQuantityKg;

      if (item.lineTotalPrice !== null && Number.isFinite(item.lineTotalPrice)) {
        hasAnyPrice = true;
        aggTotalValue += item.lineTotalPrice;
        if (item.signedQuantityKg >= 0) {
          aggInwardValue += item.lineTotalPrice;
        } else {
          aggOutwardValue += item.lineTotalPrice;
        }
      }
    }
  }

  const movementDataRows: TableCell[][] =
    sortedMovements.length > 0
      ? sortedMovements.map((mv, entryIndex) => {
        const items = mv.items.length > 0 ? mv.items : [null];
        const dateColumn = [
          `Tx Date: ${mv.transactionDate}`,
          `Posted: ${stripIstSuffix(mv.postedAtIst)}`,
          ...(mv.submittedAtIst ? [`Submitted: ${stripIstSuffix(mv.submittedAtIst)}`] : []),
        ].join('\n');
        const warehouseActorColumn = [
          `Entered by: ${formatActorDisplay(mv.actorName, mv.actorRole, mv.actorEmployeeCode, 'Owner')}`,
          `Warehouse: ${mv.warehouseName}${mv.warehouseCode ? ` (${mv.warehouseCode})` : ''}`,
        ].join('\n');
        const partyPrefix =
          mv.supplierName || mv.transactionType === 'INWARD' ? 'Supplier' : 'Customer';
        const partyDisplay = mv.partyName
          ? `${partyPrefix}: ${mv.partyName}${mv.partyCity ? ` (${mv.partyCity})` : ''}`
          : '';
        const partyRefNotesColumn = [
          partyDisplay,
          mv.referenceNumber ? `Ref: ${mv.referenceNumber}` : '',
          mv.notes ? `Notes: ${mv.notes}` : '',
        ]
          .filter(Boolean)
          .join('\n') || '—';
        const vehicleColumn = mv.vehicleNumber || '—';

        const formatItemCells = (item: (typeof items)[number]): [string, string] => {
          const weights = item
            ? computeEffectiveWeightKg({
                enteredQuantity: item.enteredQuantity,
                enteredUnit: item.enteredUnit,
                bagWeightKg: item.bagWeightKg,
                actualWeight: item.actualWeight ?? null,
                actualWeightUnit: normalizeActualWeightUnit(item.actualWeightUnit),
                estimatedWeightKg: item.estimatedWeightKg ?? null,
                actualWeightKg: item.actualWeightKg ?? null,
                effectiveWeightKg: item.effectiveWeightKg ?? item.quantityKg,
              })
            : null;
          const actualText =
            weights && weights.actualWeight !== null && weights.actualWeightUnit
              ? `${weights.actualWeight} ${weights.actualWeightUnit} (${formatKgTonnes(weights.actualWeightKg ?? 0)})`
              : 'Not provided';
          const qtyDisplay = item && weights
            ? [
              `${item.commodityName} (${mv.transactionType})`,
              `${item.enteredQuantity} ${item.enteredUnit}${item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''}`,
              `Est: ${formatKgTonnes(weights.estimatedWeightKg)} | Actual: ${actualText}`,
              `Eff: ${formatKgTonnes(weights.effectiveWeightKg)} | Signed: ${item.signedQuantityKg >= 0 ? '+' : ''}${item.signedQuantityKg} kg`,
            ].join('\n')
            : '—';

          const priceDisplay =
            item && item.pricePerUnit !== null && item.priceUnit
              ? [
                `Rate: INR ${item.pricePerUnit.toLocaleString('en-IN', { maximumFractionDigits: 4 })} / ${item.priceUnit}`,
                item.lineTotalPrice !== null
                  ? `Value: INR ${item.lineTotalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : '',
              ]
                .filter(Boolean)
                .join('\n')
              : 'Not provided';

          return [qtyDisplay, priceDisplay];
        };

        if (items.length === 1) {
          const [qtyDisplay, priceDisplay] = formatItemCells(items[0]);
          return [
            String(entryIndex + 1),
            dateColumn,
            warehouseActorColumn,
            qtyDisplay,
            priceDisplay,
            vehicleColumn,
            partyRefNotesColumn,
          ];
        }

        return [
          String(entryIndex + 1),
          dateColumn,
          warehouseActorColumn,
          buildNestedItemsTableCell(items.map((item) => formatItemCells(item))),
          '',
          vehicleColumn,
          partyRefNotesColumn,
        ];
      })
      : [['—', 'No stock movements or direct entries during this period.', '', '', '', '', '']];

  const aggregateWeightLines = [
    `Inward: +${formatKgTonnes(Math.round(aggInwardKg * 1000) / 1000)}`,
    `Outward: -${formatKgTonnes(Math.round(aggOutwardKg * 1000) / 1000)}`,
    `Net: ${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(Math.round(aggNetKg * 1000) / 1000)}`,
  ].join('\n');

  const aggregateValueText = hasAnyPrice
    ? [
      ...(aggInwardValue > 0 && aggOutwardValue > 0
        ? [`Inward: ${formatInr(aggInwardValue)}`, `Outward: ${formatInr(aggOutwardValue)}`]
        : []),
      `Total: ${formatInr(aggTotalValue)}`,
    ].join('\n')
    : '—';

  const aggregateActorsText = [
    `Entries: ${sortedMovements.length}`,
    `Approved: ${aggApprovedCount} | Direct: ${aggDirectCount}${aggReversalCount > 0 ? ` | Rev: ${aggReversalCount}` : ''}`,
  ].join('\n');

  const movementRows: TableCell[][] = [
    [
      'Sr. No.',
      'Tx Date & Posted',
      'Entered By & Warehouse',
      'Commodity & Weight Details',
      'Pricing & Value (INR)',
      'Vehicle Number',
      'Party, Ref & Notes',
    ],
    ...movementDataRows,
    ...(sortedMovements.length > 0
      ? [
        [
          { text: 'Total', bold: true, fillColor: '#F1F5F9', color: '#15548A' },
          {
            text: `${sortedMovements.length} ${sortedMovements.length === 1 ? 'entry' : 'entries'}`,
            bold: true,
            fillColor: '#F1F5F9',
            color: '#202B36',
          },
          { text: aggregateActorsText, bold: true, fillColor: '#F1F5F9', color: '#202B36' },
          { text: aggregateWeightLines, bold: true, fillColor: '#F1F5F9', color: '#202B36' },
          { text: aggregateValueText, bold: true, fillColor: '#F1F5F9', color: '#15548A' },
          {
            text:
              distinctVehicles.size > 0
                ? `${distinctVehicles.size} ${distinctVehicles.size === 1 ? 'vehicle' : 'vehicles'}`
                : '—',
            bold: true,
            fillColor: '#F1F5F9',
            color: '#202B36',
          },
          { text: '—', bold: true, fillColor: '#F1F5F9', color: '#64748B' },
        ],
      ]
      : []),
  ];

  const definition: TDocumentDefinitions = {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [24, 22, 24, 24],
    defaultStyle: { font: 'Roboto', fontSize: 6.8 },
    content: [
      ...buildBrandHeaderSection(
        `${formatReportTypeName(report.reportType)} Stock Exchange & Total Stock Report`
      ),
      {
        stack: [
          {
            text: [
              { text: 'Business: ', bold: true },
              { text: report.businessName },
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Period: ', bold: true },
              { text: `${report.periodLabel} (${report.periodStartDate} to ${report.periodEndDate})` },
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Report generated: ', bold: true },
              { text: stripIstSuffix(report.generatedAtIst) },
              { text: '      ' },
              { text: 'Trigger: ', bold: true },
              { text: report.triggerSource },
            ],
            style: 'metaLine',
          },
        ],
        margin: [0, 0, 0, 6],
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: ['*', '*', '*', '*', '*', '*'],
          body: [
            [
              'Approved Movements',
              'Owner Direct Entries',
              'Period Inward',
              'Period Outward',
              'Net Exchange',
              'Current Stock After Changes',
            ],
            [
              String(report.summary.approvedMovementCount),
              String(report.summary.directEntryCount),
              formatKgTonnes(report.summary.totalInwardKg),
              formatKgTonnes(report.summary.totalOutwardKg),
              formatKgTonnes(report.summary.netChangeKg),
              formatKgTonnes(report.summary.closingTotalStockKg),
            ],
          ],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 2, 0, 10],
      },
      {
        text: 'Current Stock After Changes (Warehouse, Commodity & Last Movement By)',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [82, 46, 74, 54, 52, 52, 50, 92, '*'],
          body: balanceBody,
        },
        layout: 'lightHorizontalLines',
        margin: [0, 2, 0, 10],
      },
      {
        text: 'Stock Movements by User (Who Performed Movements)',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [110, 100, 62, 58, 48, 95, 95, '*'],
          body: actorSummaryBody,
        },
        layout: 'lightHorizontalLines',
        margin: [0, 2, 0, 10],
      },
      {
        text: 'Approved Stock Movements & Owner Direct Stock Entries (Full Details)',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [32, 106, 128, 152, 104, 72, '*'],
          body: movementRows,
        },
        layout: 'lightHorizontalLines',
      },
    ],
    styles: SHARED_PDF_STYLES,
  };

  return definition;
}

/**
 * Streams a DhaanyaOS-branded landscape A4 PDF report containing KPI summary,
 * ending stock balances with Last Movement By, per-user movement breakdown,
 * and itemized approved movements + owner direct entries.
 */
export function streamStockReportPdf(res: Response, report: StockReportDetail): void {
  const definition = buildStockReportPdfDefinition(report);

  res.setHeader('Content-Type', 'application/pdf');
  setReportExportDisposition(res, report, 'pdf');

  const document = pdfPrinter.createPdfKitDocument(definition);
  document.on('error', (error: Error) => {
    console.error('[Stock Reports] PDF export failed:', error);
    res.destroy(error);
  });
  document.pipe(res);
  document.end();
}
