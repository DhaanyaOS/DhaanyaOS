import type { Response } from 'express';
import type { TDocumentDefinitions, TableCell } from 'pdfmake/interfaces.js';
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

/**
 * Builds the DhaanyaOS-branded landscape A4 PDF definition for Stock History
 * and Scoped Stock Transaction History exports (Warehouse, Commodity, Employee).
 */
export function buildUnifiedStockHistoryPdfDefinition(
  ctx: UnifiedHistoryPdfContext
): TDocumentDefinitions {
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
            const signedKg = resolveSignedItemKg(entry.transactionType, item);
            const signedRounded = Math.round(signedKg * 1000) / 1000;
            const qtyDisplay = [
              `${item.commodityName} (${entry.transactionType})`,
              `${item.enteredQuantity} ${item.enteredUnit}${
                item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''
              }`,
              `Norm: ${formatKgTonnes(item.quantityKg)} | Signed: ${
                signedRounded >= 0 ? '+' : ''
              }${signedRounded} kg`,
            ].join('\n');

            const lineTotal = computePdfLineTotalPrice(
              item.enteredQuantity,
              item.enteredUnit,
              item.quantityKg,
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

export interface LegacyWarehouseHistoryItem {
  id: string;
  commodityId: string;
  commodityName: string;
  entryType: 'OPENING' | 'INWARD' | 'OUTWARD' | 'REVERSAL';
  direction: 1 | -1;
  enteredQuantity: number;
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG';
  bagWeightKg: number | null;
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

/**
 * Builds the DhaanyaOS-branded landscape A4 PDF definition for the warehouse-scoped
 * transaction history endpoint (`GET /api/stock/warehouses/:warehouseId/history/export`).
 */
export function buildWarehouseStockHistoryPdfDefinition(
  ctx: LegacyWarehouseHistoryPdfContext
): TDocumentDefinitions {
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
            const signedKg =
              item.direction === -1 ? -Math.abs(item.quantityKg) : Math.abs(item.quantityKg);
            const signedRounded = Math.round(signedKg * 1000) / 1000;
            const directionText =
              tx.transactionType === 'OPENING'
                ? 'OPENING'
                : item.direction === 1
                  ? 'INWARD'
                  : 'OUTWARD';
            return [
              `${item.commodityName} (${directionText})`,
              `${item.enteredQuantity} ${item.enteredUnit}${
                item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''
              }`,
              `Norm: ${formatKgTonnes(item.quantityKg)} | Signed: ${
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
