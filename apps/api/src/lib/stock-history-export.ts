import type { Response } from 'express';
import ExcelJS from 'exceljs';
import type { TDocumentDefinitions, TableCell } from 'pdfmake/interfaces.js';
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
  computePdfLineTotalPrice,
  formatActorDisplay,
  formatInr,
  formatKgTonnes,
  formatPdfTimestamp,
  pdfPrinter,
  SHARED_PDF_STYLES,
} from './pdf-brand.js';
import {
  type ActualWeightUnit,
  computeEffectiveWeightKg,
  normalizeActualWeightUnit,
} from './stock-weights.js';

export type StockHistoryExportScope =
  | 'STOCK_HISTORY'
  | 'WAREHOUSE_DETAILS'
  | 'COMMODITY_DETAILS'
  | 'EMPLOYEE_DETAILS';

export type UnifiedPdfHistoryStatus =
  | 'POSTED'
  | 'APPROVED'
  | 'PENDING_APPROVAL'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'REVERSED';

export interface UnifiedPdfHistoryItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction?: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: ActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
  signedQuantityKg?: number;
  pricePerUnit: number | null;
  priceUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null;
}

export interface UnifiedPdfHistoryEntry {
  id: string;
  entrySource: 'SUBMISSION' | 'DIRECT';
  documentNumber: string | null;
  reversalOfDocumentNumber: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: UnifiedPdfHistoryStatus;
  transactionDate: string;
  createdAt: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  actorEmployeeCode?: string | null;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  senderName: string | null;
  senderCity: string | null;
  receiverName: string | null;
  receiverCity: string | null;
  supplierName: string | null;
  customerName: string | null;
  notes: string | null;
  rejectionReason: string | null;
  items: UnifiedPdfHistoryItem[];
}

export interface UnifiedHistoryPdfContext {
  entries: UnifiedPdfHistoryEntry[];
  businessName: string;
  exportScope: StockHistoryExportScope;
  scopeSubject?: {
    label: string;
    value: string;
  } | null;
  filterLabels: string[];
  commodityFilterId?: string;
  commoditySearch?: string;
  hasExplicitStatusFilter: boolean;
  generatedAt: string;
}

function formatHistoryStatusLabel(status: UnifiedPdfHistoryStatus): string {
  switch (status) {
    case 'POSTED':
      return 'Posted (Direct)';
    case 'APPROVED':
      return 'Approved';
    case 'PENDING_APPROVAL':
      return 'Pending approval';
    case 'REJECTED':
      return 'Rejected';
    case 'WITHDRAWN':
      return 'Withdrawn';
    case 'REVERSED':
      return 'Reversed';
  }
}

function getScopePresentation(scope: StockHistoryExportScope): {
  title: string;
  sourceLabel: string;
  emptyFilterFallback: string;
} {
  switch (scope) {
    case 'WAREHOUSE_DETAILS':
      return {
        title: 'Warehouse Stock Transaction Report',
        sourceLabel: 'Warehouse Stock Details',
        emptyFilterFallback: 'None (All Warehouse Transactions)',
      };
    case 'COMMODITY_DETAILS':
      return {
        title: 'Commodity Stock Transaction Report',
        sourceLabel: 'Commodity Stock Details',
        emptyFilterFallback: 'None (All Commodity Transactions)',
      };
    case 'EMPLOYEE_DETAILS':
      return {
        title: 'Employee Stock Transaction Report',
        sourceLabel: 'Employee Stock Details',
        emptyFilterFallback: 'None (All Employee Transactions)',
      };
    case 'STOCK_HISTORY':
    default:
      return {
        title: 'Stock History Report',
        sourceLabel: 'Stock History',
        emptyFilterFallback: 'None (All Entries)',
      };
  }
}

function resolveSignedItemKg(
  entryType: UnifiedPdfHistoryEntry['transactionType'],
  item: UnifiedPdfHistoryItem
): number {
  if (typeof item.signedQuantityKg === 'number' && Number.isFinite(item.signedQuantityKg)) {
    return item.signedQuantityKg;
  }
  if (item.direction === -1) return -Math.abs(item.quantityKg);
  if (item.direction === 1) return Math.abs(item.quantityKg);
  if (entryType === 'OUTWARD' || item.entryType === 'OUTWARD') {
    return -Math.abs(item.quantityKg);
  }
  return Math.abs(item.quantityKg);
}

function prepareUnifiedHistoryExportData(ctx: UnifiedHistoryPdfContext) {
  const presentation = getScopePresentation(ctx.exportScope);
  const commoditySearchLower = ctx.commoditySearch?.trim().toLowerCase();

  // Sort chronologically earliest -> latest entry
  const sortedEntries = [...ctx.entries].sort((a, b) => {
    if (a.transactionDate !== b.transactionDate) {
      return a.transactionDate.localeCompare(b.transactionDate);
    }
    const timeDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  let postedOrApprovedCount = 0;
  let otherStatusCount = 0;
  let aggInwardKg = 0;
  let aggOutwardKg = 0;
  let aggNetKg = 0;
  let aggInwardValue = 0;
  let aggOutwardValue = 0;
  let aggTotalValue = 0;
  let hasAnyPrice = false;
  const distinctVehicles = new Set<string>();

  const filterVisibleItems = (entry: UnifiedPdfHistoryEntry): UnifiedPdfHistoryItem[] => {
    if (!ctx.commodityFilterId && !commoditySearchLower) {
      return entry.items;
    }
    const matched = entry.items.filter((item) => {
      if (ctx.commodityFilterId && item.commodityId !== ctx.commodityFilterId) return false;
      if (commoditySearchLower && !item.commodityName.toLowerCase().includes(commoditySearchLower)) {
        return false;
      }
      return true;
    });
    return matched.length > 0 ? matched : entry.items;
  };

  for (const entry of sortedEntries) {
    const isActiveMovement = entry.status === 'POSTED' || entry.status === 'APPROVED';
    if (isActiveMovement) postedOrApprovedCount += 1;
    else otherStatusCount += 1;

    if (entry.vehicleNumber && entry.vehicleNumber.trim()) {
      distinctVehicles.add(entry.vehicleNumber.trim());
    }

    // Include row in weight/value aggregate when status is explicitly filtered,
    // or when it is an active movement (Posted / Approved / Reversed / Reversal net)
    const includeInTotals =
      ctx.hasExplicitStatusFilter ||
      entry.status === 'POSTED' ||
      entry.status === 'APPROVED' ||
      entry.status === 'REVERSED';

    if (!includeInTotals) continue;

    for (const item of filterVisibleItems(entry)) {
      const signedKg = resolveSignedItemKg(entry.transactionType, item);
      if (signedKg >= 0) aggInwardKg += signedKg;
      else aggOutwardKg += Math.abs(signedKg);
      aggNetKg += signedKg;

      const lineTotal = computePdfLineTotalPrice(
        item.enteredQuantity,
        item.enteredUnit,
        item.quantityKg,
        item.pricePerUnit,
        item.priceUnit
      );
      if (lineTotal !== null) {
        hasAnyPrice = true;
        aggTotalValue += lineTotal;
        if (signedKg >= 0) aggInwardValue += lineTotal;
        else aggOutwardValue += lineTotal;
      }
    }
  }

  return {
    presentation,
    sortedEntries,
    filterVisibleItems,
    postedOrApprovedCount,
    otherStatusCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    aggInwardValue,
    aggOutwardValue,
    aggTotalValue,
    hasAnyPrice,
    distinctVehicles,
  };
}

/**
 * Builds the DhaanyaOS-branded landscape A4 PDF definition for Stock History
 * and Scoped Stock Transaction History exports (Warehouse, Commodity, Employee).
 */
export function buildUnifiedStockHistoryPdfDefinition(
  ctx: UnifiedHistoryPdfContext
): TDocumentDefinitions {
  const {
    presentation,
    sortedEntries,
    filterVisibleItems,
    postedOrApprovedCount,
    otherStatusCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    aggInwardValue,
    aggOutwardValue,
    aggTotalValue,
    hasAnyPrice,
    distinctVehicles,
  } = prepareUnifiedHistoryExportData(ctx);

  const tableDataRows: TableCell[][] =
    sortedEntries.length > 0
      ? sortedEntries.map((entry, entryIndex) => {
          const visibleItems = filterVisibleItems(entry);
          const items = visibleItems.length > 0 ? visibleItems : [null];
          const statusLine = `Status: ${formatHistoryStatusLabel(entry.status)}${
            entry.reversalOfDocumentNumber ? ` · Rev of ${entry.reversalOfDocumentNumber}` : ''
          }`;

          const dateColumn = [
            `Tx Date: ${entry.transactionDate}`,
            `Time: ${formatPdfTimestamp(entry.createdAt)}`,
            statusLine,
          ].join('\n');

          const warehouseActorColumn = [
            `Entered by: ${formatActorDisplay(
              entry.actorName,
              entry.actorRole,
              entry.actorEmployeeCode,
              'Owner'
            )}`,
            `Warehouse: ${entry.warehouseName}${entry.warehouseCode ? ` (${entry.warehouseCode})` : ''}`,
          ].join('\n');

          const partyName = entry.supplierName || entry.customerName || entry.senderName || entry.receiverName;
          const partyCity = entry.supplierName
            ? entry.senderCity
            : entry.customerName
              ? entry.receiverCity
              : entry.senderCity || entry.receiverCity;
          const partyPrefix =
            entry.supplierName || entry.transactionType === 'INWARD'
              ? 'Supplier'
              : entry.customerName || entry.transactionType === 'OUTWARD'
                ? 'Customer'
                : 'Party';
          const partyDisplay = partyName
            ? `${partyPrefix}: ${partyName}${partyCity ? ` (${partyCity})` : ''}`
            : '';

          const partyRefNotesColumn =
            [
              partyDisplay,
              entry.referenceNumber ? `Ref: ${entry.referenceNumber}` : '',
              entry.notes ? `Notes: ${entry.notes}` : '',
              entry.rejectionReason ? `Rejected: ${entry.rejectionReason}` : '',
            ]
              .filter(Boolean)
              .join('\n') || '—';

          const vehicleColumn = entry.vehicleNumber || '—';

          const formatItemCells = (item: (typeof items)[number]): [string, string] => {
            if (!item) return ['—', 'Not provided'];
            const weights = computeEffectiveWeightKg({
              enteredQuantity: item.enteredQuantity,
              enteredUnit: item.enteredUnit,
              bagWeightKg: item.bagWeightKg,
              actualWeight: item.actualWeight ?? null,
              actualWeightUnit: normalizeActualWeightUnit(item.actualWeightUnit),
              estimatedWeightKg: item.estimatedWeightKg ?? null,
              actualWeightKg: item.actualWeightKg ?? null,
              effectiveWeightKg: item.effectiveWeightKg ?? item.quantityKg,
            });
            const signedKg = resolveSignedItemKg(entry.transactionType, item);
            const signedRounded = Math.round(signedKg * 1000) / 1000;
            const actualText =
              weights.actualWeight !== null && weights.actualWeightUnit
                ? `${weights.actualWeight} ${weights.actualWeightUnit} (${formatKgTonnes(weights.actualWeightKg ?? 0)})`
                : 'Not provided';
            const qtyDisplay = [
              `${item.commodityName} (${entry.transactionType})`,
              `${item.enteredQuantity} ${item.enteredUnit}${
                item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''
              }`,
              `Est: ${formatKgTonnes(weights.estimatedWeightKg)} | Actual: ${actualText}`,
              `Eff: ${formatKgTonnes(weights.effectiveWeightKg)} | Signed: ${
                signedRounded >= 0 ? '+' : ''
              }${signedRounded} kg`,
            ].join('\n');

            const lineTotal = computePdfLineTotalPrice(
              item.enteredQuantity,
              item.enteredUnit,
              weights.effectiveWeightKg,
              item.pricePerUnit,
              item.priceUnit
            );
            const priceDisplay =
              item.pricePerUnit !== null && item.priceUnit
                ? [
                    `Rate: INR ${item.pricePerUnit.toLocaleString('en-IN', {
                      maximumFractionDigits: 4,
                    })} / ${item.priceUnit}`,
                    lineTotal !== null ? `Value: ${formatInr(lineTotal)}` : '',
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
      : [['—', 'No stock entries match the selected filters.', '', '', '', '', '']];

  const aggregateWeightLines = [
    `Inward: +${formatKgTonnes(aggInwardKg)}`,
    `Outward: -${formatKgTonnes(aggOutwardKg)}`,
    `Net: ${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
  ].join('\n');

  const aggregateValueText = hasAnyPrice
    ? [
        ...(aggInwardValue > 0 && aggOutwardValue > 0
          ? [`Inward: ${formatInr(aggInwardValue)}`, `Outward: ${formatInr(aggOutwardValue)}`]
          : []),
        `Total: ${formatInr(aggTotalValue)}`,
      ].join('\n')
    : '—';

  const aggregateStatusSummary = [
    `Entries: ${sortedEntries.length}`,
    `Posted/Approved: ${postedOrApprovedCount}${otherStatusCount > 0 ? ` | Other: ${otherStatusCount}` : ''}`,
  ].join('\n');

  const tableBody: TableCell[][] = [
    [
      'Sr. No.',
      'Tx Date & Posted',
      'Entered By & Warehouse',
      'Commodity & Weight Details',
      'Pricing & Value (INR)',
      'Vehicle Number',
      'Party, Ref & Notes',
    ],
    ...tableDataRows,
    ...(sortedEntries.length > 0
      ? [
          [
            { text: 'Total', bold: true, fillColor: '#F1F5F9', color: '#15548A' },
            {
              text: `${sortedEntries.length} ${sortedEntries.length === 1 ? 'entry' : 'entries'}`,
              bold: true,
              fillColor: '#F1F5F9',
              color: '#202B36',
            },
            { text: aggregateStatusSummary, bold: true, fillColor: '#F1F5F9', color: '#202B36' },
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

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [24, 22, 24, 24],
    defaultStyle: { font: 'Roboto', fontSize: 6.8 },
    content: [
      ...buildBrandHeaderSection(presentation.title),
      {
        stack: [
          {
            text: [
              { text: 'Business: ', bold: true },
              { text: ctx.businessName },
              ...(ctx.scopeSubject
                ? [
                    { text: '      ' },
                    { text: `${ctx.scopeSubject.label}: `, bold: true },
                    { text: ctx.scopeSubject.value },
                  ]
                : []),
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Source: ', bold: true },
              { text: presentation.sourceLabel },
              { text: '      ' },
              { text: 'Filters: ', bold: true },
              {
                text:
                  ctx.filterLabels.length > 0
                    ? ctx.filterLabels.join(' | ')
                    : presentation.emptyFilterFallback,
              },
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Report generated: ', bold: true },
              { text: formatPdfTimestamp(ctx.generatedAt) },
              { text: '      ' },
              { text: 'Total Entries: ', bold: true },
              { text: String(sortedEntries.length) },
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
              'Total Entries',
              'Posted / Approved',
              'Pending / Other',
              'Total Inward',
              'Total Outward',
              'Net Exchange',
            ],
            [
              String(sortedEntries.length),
              String(postedOrApprovedCount),
              String(otherStatusCount),
              formatKgTonnes(aggInwardKg),
              formatKgTonnes(aggOutwardKg),
              `${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
            ],
          ],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 2, 0, 10],
      },
      {
        text: 'Stock Entries & Transaction Details',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [32, 106, 128, 152, 104, 72, '*'],
          body: tableBody,
        },
        layout: 'lightHorizontalLines',
      },
    ],
    styles: SHARED_PDF_STYLES,
  };
}

export function streamUnifiedStockHistoryPdf(
  res: Response,
  ctx: UnifiedHistoryPdfContext,
  filename: string
): void {
  const definition = buildUnifiedStockHistoryPdfDefinition(ctx);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );

  const document = pdfPrinter.createPdfKitDocument(definition);
  document.on('error', (error: Error) => {
    console.error('[Stock History Route] PDF stream failed:', error);
    res.destroy(error);
  });
  document.pipe(res);
  document.end();
}

/**
 * Builds the DhaanyaOS-branded Excel workbook for Stock History
 * and Scoped Stock Transaction History exports (Warehouse, Commodity, Employee).
 */
export function buildUnifiedStockHistoryExcelWorkbook(
  ctx: UnifiedHistoryPdfContext
): ExcelJS.Workbook {
  const {
    presentation,
    sortedEntries,
    filterVisibleItems,
    postedOrApprovedCount,
    otherStatusCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    aggInwardValue,
    aggOutwardValue,
    aggTotalValue,
    hasAnyPrice,
    distinctVehicles,
  } = prepareUnifiedHistoryExportData(ctx);

  const workbook = createBrandedWorkbook();
  const sheet = workbook.addWorksheet(presentation.title.slice(0, 31));
  const headers = [
    'Sr. No.',
    'Tx Date',
    'Recorded Time',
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
  const totalCols = headers.length;
  sheet.columns = [
    { key: 'srNo', width: 10 },
    { key: 'txDate', width: 17 },
    { key: 'createdAt', width: 22 },
    { key: 'status', width: 18 },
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
    { key: 'notes', width: 32 },
  ];

  const firstMetaRow: Array<{ label: string; value: string }> = [
    { label: 'Business', value: ctx.businessName },
  ];
  if (ctx.scopeSubject) {
    firstMetaRow.push({ label: ctx.scopeSubject.label, value: ctx.scopeSubject.value });
  }
  firstMetaRow.push({ label: 'Source', value: presentation.sourceLabel });

  let nextRow = addBrandedExcelHeader(workbook, sheet, {
    title: presentation.title,
    totalCols,
    logoColSpan: 2,
    metaRows: [
      firstMetaRow,
      [
        {
          label: 'Filters',
          value:
            ctx.filterLabels.length > 0
              ? ctx.filterLabels.join(' | ')
              : presentation.emptyFilterFallback,
        },
        { label: 'Report Generated', value: formatPdfTimestamp(ctx.generatedAt) },
        { label: 'Total Entries', value: String(sortedEntries.length) },
      ],
    ],
  });

  nextRow = addExcelKpiStrip(sheet, nextRow, totalCols, [
    { label: 'Total Entries', value: sortedEntries.length, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Posted / Approved', value: postedOrApprovedCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Pending / Other', value: otherStatusCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Total Inward', value: formatKgTonnes(aggInwardKg), colorArgb: EXCEL_COLORS.inwardGreen },
    { label: 'Total Outward', value: formatKgTonnes(aggOutwardKg), colorArgb: EXCEL_COLORS.outwardRed },
    {
      label: 'Net Exchange',
      value: `${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
      colorArgb: EXCEL_COLORS.brandNavy,
    },
  ]);

  nextRow = addExcelSectionTitle(
    sheet,
    nextRow,
    totalCols,
    'Stock Entries & Transaction Details (Earliest to Latest)'
  );

  const headerRowNum = nextRow;
  addStyledTableHeaderRow(sheet, headerRowNum, headers, [9, 11, 12, 13, 15, 16, 17, 18, 20]);
  nextRow += 1;

  if (sortedEntries.length === 0) {
    const emptyRow = sheet.getRow(nextRow);
    emptyRow.getCell(1).value = 'No stock entries match the selected filters.';
    sheet.mergeCells(nextRow, 1, nextRow, totalCols);
    styleDataRow(emptyRow, totalCols, { isEntryEnd: true });
    nextRow += 1;
  } else {
    sortedEntries.forEach((entry, entryIndex) => {
      const visibleItems = filterVisibleItems(entry);
      const items = visibleItems.length > 0 ? visibleItems : [null];
      const statusDisplay = `${formatHistoryStatusLabel(entry.status)}${
        entry.reversalOfDocumentNumber ? ` · Rev of ${entry.reversalOfDocumentNumber}` : ''
      }`;
      const actorDisplay = formatActorDisplay(
        entry.actorName,
        entry.actorRole,
        entry.actorEmployeeCode,
        'Owner'
      );
      const warehouseDisplay = `${entry.warehouseName}${entry.warehouseCode ? ` (${entry.warehouseCode})` : ''}`;

      const partyParts: string[] = [];
      if (entry.senderName || entry.supplierName) {
        const name = entry.senderName || entry.supplierName;
        partyParts.push(`Supplier: ${name}${entry.senderCity ? ` (${entry.senderCity})` : ''}`);
      } else if (entry.receiverName || entry.customerName) {
        const name = entry.receiverName || entry.customerName;
        partyParts.push(`Customer: ${name}${entry.receiverCity ? ` (${entry.receiverCity})` : ''}`);
      }
      const partyDisplay = partyParts.join(' | ') || '—';

      const refAndNotes = [
        entry.referenceNumber ? `Ref: ${entry.referenceNumber}` : null,
        entry.notes ? `Notes: ${entry.notes}` : null,
        entry.rejectionReason ? `Rejected: ${entry.rejectionReason}` : null,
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
        const signedKg = item ? resolveSignedItemKg(entry.transactionType, item) : 0;
        const effKg = weights ? weights.effectiveWeightKg : 0;
        const lineTotal = item && weights
          ? computePdfLineTotalPrice(
              item.enteredQuantity,
              item.enteredUnit,
              weights.effectiveWeightKg,
              item.pricePerUnit,
              item.priceUnit
            )
          : null;
        const itemType = item ? item.entryType : entry.transactionType;

        const row = sheet.getRow(nextRow);
        row.values = [
          entryIndex + 1,
          entry.transactionDate,
          formatPdfTimestamp(entry.createdAt),
          statusDisplay,
          actorDisplay,
          warehouseDisplay,
          item?.commodityName || '—',
          itemType,
          item?.enteredQuantity ?? '',
          item?.enteredUnit || '',
          item?.bagWeightKg ?? '',
          weights ? weights.estimatedWeightKg : '',
          weights?.actualWeight ?? 'Not provided',
          weights?.actualWeightUnit ?? '',
          weights ? effKg : '',
          weights ? Math.round((effKg / 1000) * 1000) / 1000 : '',
          item ? signedKg : '',
          item?.pricePerUnit ?? '',
          item?.priceUnit || '',
          lineTotal ?? '',
          entry.vehicleNumber || '—',
          partyDisplay,
          refAndNotes || '—',
        ];
        row.height = 22;
        styleDataRow(row, totalCols, {
          zebra: entryIndex % 2 === 1,
          isInternalItemBreak: !isLastItem,
          isEntryEnd: isLastItem,
          rightAlignedCols: [9, 11, 12, 13, 15, 16, 17, 18, 20],
          centerAlignedCols: [1],
        });

        row.getCell(1).numFmt = EXCEL_NUM_FMTS.integer;
        row.getCell(9).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(11).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(12).numFmt = EXCEL_NUM_FMTS.qty;
        if (weights?.actualWeight !== null && weights?.actualWeight !== undefined) {
          row.getCell(13).numFmt = EXCEL_NUM_FMTS.qty;
        }
        row.getCell(15).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(16).numFmt = EXCEL_NUM_FMTS.tonnes;
        row.getCell(17).numFmt = EXCEL_NUM_FMTS.signedQty;
        row.getCell(18).numFmt = EXCEL_NUM_FMTS.unitPrice;
        row.getCell(20).numFmt = EXCEL_NUM_FMTS.inr;

        row.getCell(4).font = {
          bold: true,
          size: 10,
          color: {
            argb:
              entry.status === 'POSTED' || entry.status === 'APPROVED'
                ? EXCEL_COLORS.inwardGreen
                : entry.status === 'PENDING_APPROVAL'
                  ? EXCEL_COLORS.pendingAmber
                  : EXCEL_COLORS.outwardRed,
          },
        };
        row.getCell(8).font = {
          bold: true,
          size: 10,
          color: {
            argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed,
          },
        };
        row.getCell(17).font = {
          bold: true,
          size: 10,
          color: {
            argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed,
          },
        };

        nextRow += 1;
      });
    });

    const totalRow = sheet.getRow(nextRow);
    const weightSummaryNote = `In: +${Math.round(aggInwardKg).toLocaleString('en-IN')} kg | Out: -${Math.round(aggOutwardKg).toLocaleString('en-IN')} kg`;
    totalRow.values = [
      'Total',
      `${sortedEntries.length} entries`,
      '',
      `Posted/Approved: ${postedOrApprovedCount}${otherStatusCount > 0 ? ` | Other: ${otherStatusCount}` : ''}`,
      '',
      '',
      weightSummaryNote,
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
    styleTotalFooterRow(totalRow, totalCols, [9, 11, 12, 13, 15, 16, 17, 18, 20]);
    totalRow.getCell(15).numFmt = EXCEL_NUM_FMTS.qty;
    totalRow.getCell(16).numFmt = EXCEL_NUM_FMTS.tonnes;
    totalRow.getCell(17).numFmt = EXCEL_NUM_FMTS.signedQty;
    if (hasAnyPrice) {
      totalRow.getCell(20).numFmt = EXCEL_NUM_FMTS.inr;
    }
  }

  configureLandscapeSheet(sheet, headerRowNum);
  return workbook;
}

export async function streamUnifiedStockHistoryExcel(
  res: Response,
  ctx: UnifiedHistoryPdfContext,
  filename: string
): Promise<void> {
  const workbook = buildUnifiedStockHistoryExcelWorkbook(ctx);
  setExcelContentDisposition(res, filename);
  await workbook.xlsx.write(res);
  res.end();
}

export interface LegacyWarehouseHistoryItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
  estimatedWeightKg?: number;
  actualWeight?: number | null;
  actualWeightUnit?: ActualWeightUnit | null;
  actualWeightKg?: number | null;
  effectiveWeightKg?: number;
  quantityKg: number;
}

export interface LegacyWarehouseHistoryTx {
  id: string;
  documentNumber: string;
  transactionType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  status: 'POSTED' | 'REVERSED';
  transactionDate: string;
  referenceNumber: string | null;
  vehicleNumber: string | null;
  supplierName: string | null;
  customerName: string | null;
  createdAt: string;
  actorUserId: string;
  actorRole: 'EMPLOYEE' | 'OWNER_ADMIN';
  actorName: string;
  reversalOfDocumentNumber: string | null;
  entries: LegacyWarehouseHistoryItem[];
}

export interface LegacyWarehouseHistoryPdfContext {
  transactions: LegacyWarehouseHistoryTx[];
  businessName: string;
  warehouseName: string;
  warehouseCode?: string | null;
  filterLabels: string[];
  generatedAt: string;
}

function prepareWarehouseHistoryExportData(ctx: LegacyWarehouseHistoryPdfContext) {
  const sortedTxs = [...ctx.transactions].sort((a, b) => {
    if (a.transactionDate !== b.transactionDate) {
      return a.transactionDate.localeCompare(b.transactionDate);
    }
    const timeDiff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    if (Number.isFinite(timeDiff) && timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  let postedCount = 0;
  let reversedCount = 0;
  let aggInwardKg = 0;
  let aggOutwardKg = 0;
  let aggNetKg = 0;
  const distinctVehicles = new Set<string>();

  for (const tx of sortedTxs) {
    if (tx.status === 'REVERSED') reversedCount += 1;
    else postedCount += 1;

    if (tx.vehicleNumber && tx.vehicleNumber.trim()) {
      distinctVehicles.add(tx.vehicleNumber.trim());
    }

    for (const item of tx.entries) {
      const signedKg = item.direction === -1 ? -Math.abs(item.quantityKg) : Math.abs(item.quantityKg);
      if (signedKg >= 0) aggInwardKg += signedKg;
      else aggOutwardKg += Math.abs(signedKg);
      aggNetKg += signedKg;
    }
  }

  return {
    sortedTxs,
    postedCount,
    reversedCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    distinctVehicles,
  };
}

/**
 * Builds the DhaanyaOS-branded landscape A4 PDF definition for the warehouse-scoped
 * transaction history endpoint (`GET /api/stock/warehouses/:warehouseId/history/export`).
 */
export function buildWarehouseStockHistoryPdfDefinition(
  ctx: LegacyWarehouseHistoryPdfContext
): TDocumentDefinitions {
  const {
    sortedTxs,
    postedCount,
    reversedCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    distinctVehicles,
  } = prepareWarehouseHistoryExportData(ctx);

  const dataRows: TableCell[][] =
    sortedTxs.length > 0
      ? sortedTxs.map((tx, txIndex) => {
          const items = tx.entries.length > 0 ? tx.entries : [null];
          const statusLabel = tx.status === 'REVERSED' ? 'Reversed' : 'Posted';
          const dateColumn = [
            `Tx Date: ${tx.transactionDate}`,
            `Time: ${formatPdfTimestamp(tx.createdAt)}`,
            `Status: ${statusLabel}${tx.reversalOfDocumentNumber ? ` · Rev of ${tx.reversalOfDocumentNumber}` : ''}`,
          ].join('\n');

          const actorColumn = [
            `Entered by: ${formatActorDisplay(tx.actorName, tx.actorRole, null, 'Owner')}`,
            `Warehouse: ${ctx.warehouseName}${ctx.warehouseCode ? ` (${ctx.warehouseCode})` : ''}`,
          ].join('\n');

          const partyDisplay = tx.supplierName
            ? `Supplier: ${tx.supplierName}`
            : tx.customerName
              ? `Customer: ${tx.customerName}`
              : '';
          const partyRefColumn =
            [partyDisplay, tx.referenceNumber ? `Ref: ${tx.referenceNumber}` : '']
              .filter(Boolean)
              .join('\n') || '—';

          const vehicleColumn = tx.vehicleNumber || '—';

          const formatItemLine = (item: (typeof items)[number]): string => {
            if (!item) return '—';
            const weights = computeEffectiveWeightKg({
              enteredQuantity: item.enteredQuantity,
              enteredUnit: item.enteredUnit,
              bagWeightKg: item.bagWeightKg,
              actualWeight: item.actualWeight ?? null,
              actualWeightUnit: normalizeActualWeightUnit(item.actualWeightUnit),
              estimatedWeightKg: item.estimatedWeightKg ?? null,
              actualWeightKg: item.actualWeightKg ?? null,
              effectiveWeightKg: item.effectiveWeightKg ?? item.quantityKg,
            });
            const signedKg =
              item.direction === -1 ? -Math.abs(weights.effectiveWeightKg) : Math.abs(weights.effectiveWeightKg);
            const signedRounded = Math.round(signedKg * 1000) / 1000;
            const directionText =
              tx.transactionType === 'OPENING'
                ? 'OPENING'
                : item.direction === 1
                  ? 'INWARD'
                  : 'OUTWARD';
            const actualText =
              weights.actualWeight !== null && weights.actualWeightUnit
                ? `${weights.actualWeight} ${weights.actualWeightUnit} (${formatKgTonnes(weights.actualWeightKg ?? 0)})`
                : 'Not provided';
            return [
              `${item.commodityName} (${directionText})`,
              `${item.enteredQuantity} ${item.enteredUnit}${
                item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''
              }`,
              `Est: ${formatKgTonnes(weights.estimatedWeightKg)} | Actual: ${actualText}`,
              `Eff: ${formatKgTonnes(weights.effectiveWeightKg)} | Signed: ${
                signedRounded >= 0 ? '+' : ''
              }${signedRounded} kg`,
            ].join('\n');
          };

          const itemCell: TableCell =
            items.length <= 1
              ? formatItemLine(items[0])
              : {
                  margin: [-4, -2, -4, -2],
                  table: {
                    dontBreakRows: true,
                    widths: ['*'],
                    body: items.map((item) => [formatItemLine(item)]),
                  },
                  layout: {
                    hLineWidth: (i, node) =>
                      i > 0 && i < node.table.body.length ? 0.8 : 0,
                    vLineWidth: () => 0,
                    hLineColor: () => '#475569',
                    paddingLeft: () => 4,
                    paddingRight: () => 4,
                    paddingTop: (i) => (i > 0 ? 4 : 2),
                    paddingBottom: (i, node) =>
                      i < node.table.body.length - 1 ? 4 : 2,
                  },
                };

          return [
            String(txIndex + 1),
            dateColumn,
            actorColumn,
            itemCell,
            vehicleColumn,
            partyRefColumn,
          ];
        })
      : [['—', 'No transactions match these filters.', '', '', '', '']];

  const aggregateWeightLines = [
    `Inward: +${formatKgTonnes(aggInwardKg)}`,
    `Outward: -${formatKgTonnes(aggOutwardKg)}`,
    `Net: ${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
  ].join('\n');

  const bodyRows: TableCell[][] = [
    [
      'Sr. No.',
      'Tx Date & Posted',
      'Entered By & Warehouse',
      'Commodity & Weight Details',
      'Vehicle Number',
      'Party & Reference',
    ],
    ...dataRows,
    ...(sortedTxs.length > 0
      ? [
          [
            { text: 'Total', bold: true, fillColor: '#F1F5F9', color: '#15548A' },
            {
              text: `${sortedTxs.length} ${sortedTxs.length === 1 ? 'entry' : 'entries'}`,
              bold: true,
              fillColor: '#F1F5F9',
              color: '#202B36',
            },
            {
              text: `Posted: ${postedCount}${reversedCount > 0 ? ` | Reversed: ${reversedCount}` : ''}`,
              bold: true,
              fillColor: '#F1F5F9',
              color: '#202B36',
            },
            { text: aggregateWeightLines, bold: true, fillColor: '#F1F5F9', color: '#202B36' },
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

  const warehouseDisplay = ctx.warehouseCode
    ? `${ctx.warehouseName} (${ctx.warehouseCode})`
    : ctx.warehouseName;

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [24, 22, 24, 24],
    defaultStyle: { font: 'Roboto', fontSize: 6.8 },
    content: [
      ...buildBrandHeaderSection('Warehouse Stock Transaction Report'),
      {
        stack: [
          {
            text: [
              { text: 'Business: ', bold: true },
              { text: ctx.businessName },
              { text: '      ' },
              { text: 'Warehouse: ', bold: true },
              { text: warehouseDisplay },
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Source: ', bold: true },
              { text: 'Warehouse Stock Details' },
              { text: '      ' },
              { text: 'Filters: ', bold: true },
              {
                text:
                  ctx.filterLabels.length > 0
                    ? ctx.filterLabels.join(' | ')
                    : 'None (All Warehouse Transactions)',
              },
            ],
            style: 'metaLine',
          },
          {
            text: [
              { text: 'Report generated: ', bold: true },
              { text: formatPdfTimestamp(ctx.generatedAt) },
              { text: '      ' },
              { text: 'Total Transactions: ', bold: true },
              { text: String(sortedTxs.length) },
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
              'Total Transactions',
              'Posted',
              'Reversed',
              'Total Inward',
              'Total Outward',
              'Net Exchange',
            ],
            [
              String(sortedTxs.length),
              String(postedCount),
              String(reversedCount),
              formatKgTonnes(aggInwardKg),
              formatKgTonnes(aggOutwardKg),
              `${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
            ],
          ],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 2, 0, 10],
      },
      {
        text: 'Warehouse Stock Transactions',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: [32, 112, 140, 196, 82, '*'],
          body: bodyRows,
        },
        layout: 'lightHorizontalLines',
      },
    ],
    styles: SHARED_PDF_STYLES,
  };
}

export function streamWarehouseStockHistoryPdf(
  res: Response,
  ctx: LegacyWarehouseHistoryPdfContext
): void {
  const definition = buildWarehouseStockHistoryPdfDefinition(ctx);
  const document = pdfPrinter.createPdfKitDocument(definition);
  document.on('error', (error: Error) => {
    console.error('[Warehouse History Route] PDF stream failed:', error);
    res.destroy(error);
  });
  document.pipe(res);
  document.end();
}

/**
 * Builds the DhaanyaOS-branded Excel workbook for the warehouse-scoped transaction
 * history endpoint (`GET /api/stock/warehouses/:warehouseId/history/export?format=xlsx`).
 */
export function buildWarehouseStockHistoryExcelWorkbook(
  ctx: LegacyWarehouseHistoryPdfContext
): ExcelJS.Workbook {
  const {
    sortedTxs,
    postedCount,
    reversedCount,
    aggInwardKg,
    aggOutwardKg,
    aggNetKg,
    distinctVehicles,
  } = prepareWarehouseHistoryExportData(ctx);

  const workbook = createBrandedWorkbook();
  const sheet = workbook.addWorksheet('Warehouse Stock History');
  const headers = [
    'Sr. No.',
    'Tx Date',
    'Recorded Time',
    'Status',
    'Entered By',
    'Warehouse',
    'Commodity',
    'Direction',
    'Quantity',
    'Unit',
    'Bag Wt (kg)',
    'Est Wt (kg)',
    'Actual Wt',
    'Actual Unit',
    'Effective Wt (kg)',
    'Effective (T)',
    'Signed Effective (kg)',
    'Vehicle Number',
    'Party (Supplier / Customer)',
    'Reference #',
  ];
  const totalCols = headers.length;
  sheet.columns = [
    { key: 'srNo', width: 10 },
    { key: 'txDate', width: 17 },
    { key: 'createdAt', width: 22 },
    { key: 'status', width: 16 },
    { key: 'enteredBy', width: 26 },
    { key: 'warehouse', width: 24 },
    { key: 'commodity', width: 20 },
    { key: 'direction', width: 13 },
    { key: 'qty', width: 12 },
    { key: 'unit', width: 14 },
    { key: 'bagWeight', width: 12 },
    { key: 'estKg', width: 14 },
    { key: 'actualWt', width: 14 },
    { key: 'actualUnit', width: 14 },
    { key: 'effKg', width: 16 },
    { key: 'effT', width: 13 },
    { key: 'signedKg', width: 18 },
    { key: 'vehicle', width: 16 },
    { key: 'party', width: 26 },
    { key: 'reference', width: 18 },
  ];

  const warehouseDisplay = `${ctx.warehouseName}${ctx.warehouseCode ? ` (${ctx.warehouseCode})` : ''}`;

  let nextRow = addBrandedExcelHeader(workbook, sheet, {
    title: 'Warehouse Stock Transaction Report',
    totalCols,
    logoColSpan: 2,
    metaRows: [
      [
        { label: 'Business', value: ctx.businessName },
        { label: 'Warehouse', value: warehouseDisplay },
        { label: 'Source', value: 'Warehouse Stock Details' },
      ],
      [
        {
          label: 'Filters',
          value:
            ctx.filterLabels.length > 0
              ? ctx.filterLabels.join(' | ')
              : 'None (All Warehouse Transactions)',
        },
        { label: 'Report Generated', value: formatPdfTimestamp(ctx.generatedAt) },
        { label: 'Total Transactions', value: String(sortedTxs.length) },
      ],
    ],
  });

  nextRow = addExcelKpiStrip(sheet, nextRow, totalCols, [
    { label: 'Total Transactions', value: sortedTxs.length, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Posted', value: postedCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Reversed', value: reversedCount, numFmt: EXCEL_NUM_FMTS.integer },
    { label: 'Total Inward', value: formatKgTonnes(aggInwardKg), colorArgb: EXCEL_COLORS.inwardGreen },
    { label: 'Total Outward', value: formatKgTonnes(aggOutwardKg), colorArgb: EXCEL_COLORS.outwardRed },
    {
      label: 'Net Exchange',
      value: `${aggNetKg >= 0 ? '+' : ''}${formatKgTonnes(aggNetKg)}`,
      colorArgb: EXCEL_COLORS.brandNavy,
    },
  ]);

  nextRow = addExcelSectionTitle(
    sheet,
    nextRow,
    totalCols,
    'Warehouse Stock Transactions (Earliest to Latest)'
  );

  const headerRowNum = nextRow;
  addStyledTableHeaderRow(sheet, headerRowNum, headers, [9, 11, 12, 13, 15, 16, 17]);
  nextRow += 1;

  if (sortedTxs.length === 0) {
    const emptyRow = sheet.getRow(nextRow);
    emptyRow.getCell(1).value = 'No stock transactions match the selected filters.';
    sheet.mergeCells(nextRow, 1, nextRow, totalCols);
    styleDataRow(emptyRow, totalCols, { isEntryEnd: true });
    nextRow += 1;
  } else {
    sortedTxs.forEach((tx, txIndex) => {
      const items = tx.entries.length > 0 ? tx.entries : [null];
      const statusDisplay = `${tx.status === 'REVERSED' ? 'Reversed' : 'Posted'}${
        tx.reversalOfDocumentNumber ? ` · Rev of ${tx.reversalOfDocumentNumber}` : ''
      }`;
      const actorDisplay = formatActorDisplay(tx.actorName, tx.actorRole, null, 'Owner');
      const partyDisplay = tx.supplierName
        ? `Supplier: ${tx.supplierName}`
        : tx.customerName
          ? `Customer: ${tx.customerName}`
          : '—';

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
        const effKg = weights ? weights.effectiveWeightKg : 0;
        const signedKg = item
          ? item.direction === -1
            ? -Math.abs(effKg)
            : Math.abs(effKg)
          : 0;
        const directionLabel =
          item && item.entryType === 'OPENING'
            ? 'OPENING'
            : signedKg >= 0
              ? 'INWARD'
              : 'OUTWARD';

        const row = sheet.getRow(nextRow);
        row.values = [
          txIndex + 1,
          tx.transactionDate,
          formatPdfTimestamp(tx.createdAt),
          statusDisplay,
          actorDisplay,
          warehouseDisplay,
          item?.commodityName || '—',
          directionLabel,
          item?.enteredQuantity ?? '',
          item?.enteredUnit || '',
          item?.bagWeightKg ?? '',
          weights ? weights.estimatedWeightKg : '',
          weights?.actualWeight ?? 'Not provided',
          weights?.actualWeightUnit ?? '',
          weights ? effKg : '',
          weights ? Math.round((effKg / 1000) * 1000) / 1000 : '',
          item ? signedKg : '',
          tx.vehicleNumber || '—',
          partyDisplay,
          tx.referenceNumber || '—',
        ];
        row.height = 22;
        styleDataRow(row, totalCols, {
          zebra: txIndex % 2 === 1,
          isInternalItemBreak: !isLastItem,
          isEntryEnd: isLastItem,
          rightAlignedCols: [9, 11, 12, 13, 15, 16, 17],
          centerAlignedCols: [1],
        });

        row.getCell(1).numFmt = EXCEL_NUM_FMTS.integer;
        row.getCell(9).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(11).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(12).numFmt = EXCEL_NUM_FMTS.qty;
        if (weights?.actualWeight !== null && weights?.actualWeight !== undefined) {
          row.getCell(13).numFmt = EXCEL_NUM_FMTS.qty;
        }
        row.getCell(15).numFmt = EXCEL_NUM_FMTS.qty;
        row.getCell(16).numFmt = EXCEL_NUM_FMTS.tonnes;
        row.getCell(17).numFmt = EXCEL_NUM_FMTS.signedQty;

        row.getCell(8).font = {
          bold: true,
          size: 10,
          color: { argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed },
        };
        row.getCell(17).font = {
          bold: true,
          size: 10,
          color: { argb: signedKg >= 0 ? EXCEL_COLORS.inwardGreen : EXCEL_COLORS.outwardRed },
        };

        nextRow += 1;
      });
    });

    const totalRow = sheet.getRow(nextRow);
    const weightSummaryNote = `In: +${Math.round(aggInwardKg).toLocaleString('en-IN')} kg | Out: -${Math.round(aggOutwardKg).toLocaleString('en-IN')} kg`;
    totalRow.values = [
      'Total',
      `${sortedTxs.length} ${sortedTxs.length === 1 ? 'entry' : 'entries'}`,
      '',
      `Posted: ${postedCount}${reversedCount > 0 ? ` | Reversed: ${reversedCount}` : ''}`,
      '',
      '',
      weightSummaryNote,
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
      distinctVehicles.size > 0
        ? `${distinctVehicles.size} vehicle${distinctVehicles.size === 1 ? '' : 's'}`
        : '—',
      '',
      '',
    ];
    styleTotalFooterRow(totalRow, totalCols, [9, 11, 12, 13, 15, 16, 17]);
    totalRow.getCell(15).numFmt = EXCEL_NUM_FMTS.qty;
    totalRow.getCell(16).numFmt = EXCEL_NUM_FMTS.tonnes;
    totalRow.getCell(17).numFmt = EXCEL_NUM_FMTS.signedQty;
  }

  configureLandscapeSheet(sheet, headerRowNum);
  return workbook;
}

export async function streamWarehouseStockHistoryExcel(
  res: Response,
  ctx: LegacyWarehouseHistoryPdfContext,
  filename?: string
): Promise<void> {
  const workbook = buildWarehouseStockHistoryExcelWorkbook(ctx);
  if (filename) {
    setExcelContentDisposition(res, filename);
  } else {
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }
  await workbook.xlsx.write(res);
  res.end();
}
