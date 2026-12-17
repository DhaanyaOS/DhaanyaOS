import { createRequire } from 'node:module';
import { Response } from 'express';
import ExcelJS from 'exceljs';
import PdfPrinter from 'pdfmake';
import { StockReportDetail } from './stock-reports-builder.js';

const require = createRequire(import.meta.url);
const pdfVirtualFonts: Record<string, string> = require('pdfmake/build/vfs_fonts.js');

const pdfPrinter = new PdfPrinter({
  Roboto: {
    normal: Buffer.from(pdfVirtualFonts['Roboto-Regular.ttf'], 'base64'),
    bold: Buffer.from(pdfVirtualFonts['Roboto-Medium.ttf'], 'base64'),
    italics: Buffer.from(pdfVirtualFonts['Roboto-Italic.ttf'], 'base64'),
    bolditalics: Buffer.from(pdfVirtualFonts['Roboto-MediumItalic.ttf'], 'base64'),
  },
});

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

function setReportExportDisposition(
  res: Response,
  report: StockReportDetail,
  format: 'xlsx' | 'pdf'
): void {
  const bizSlug = sanitizeFilenameSegment(report.businessName);
  const typeSlug = report.reportType.toLowerCase();
  const periodSlug = sanitizeFilenameSegment(report.periodKey);
  const filename = `${bizSlug}-${typeSlug}-stock-report-${periodSlug}.${format}`;
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
}

function formatSourceLabel(source: string): string {
  if (source === 'APPROVED_MOVEMENT') return 'Approved Stock Movement';
  if (source === 'OWNER_DIRECT_ENTRY') return 'Owner Direct Entry';
  return 'Reversal Entry';
}

function formatKgTonnes(kg: number): string {
  const tonnes = Math.round((kg / 1000) * 1000) / 1000;
  return `${kg.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg (${tonnes.toFixed(3)} T)`;
}

function formatActorDisplay(
  name: string | null | undefined,
  role: 'EMPLOYEE' | 'OWNER_ADMIN' | null | undefined,
  employeeCode?: string | null
): string {
  if (!name) return '—';
  const roleLabel = role === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin';
  return employeeCode ? `${name} (${roleLabel} · ${employeeCode})` : `${name} (${roleLabel})`;
}

/**
 * Streams a multi-sheet Excel workbook containing:
 *   1) Summary, Warehouse & Commodity Current Stock After Changes (with Last Movement By) + User Breakdown
 *   2) Approved Stock Movements & Owner Direct Stock Entries (with full actor/party/pricing details)
 */
export async function streamStockReportExcel(
  res: Response,
  report: StockReportDetail
): Promise<void> {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  setReportExportDisposition(res, report, 'xlsx');

  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: res,
    useStyles: true,
    useSharedStrings: true,
  });

  // Sheet 1: Summary & Current Stock
  const summarySheet = workbook.addWorksheet('Summary & Current Stock');
  summarySheet.columns = [
    { key: 'col1', width: 26 },
    { key: 'col2', width: 15 },
    { key: 'col3', width: 22 },
    { key: 'col4', width: 17, style: { numFmt: '#,##0.###' } },
    { key: 'col5', width: 17, style: { numFmt: '#,##0.###' } },
    { key: 'col6', width: 17, style: { numFmt: '#,##0.###' } },
    { key: 'col7', width: 17, style: { numFmt: '#,##0.###' } },
    { key: 'col8', width: 20, style: { numFmt: '#,##0.###' } },
    { key: 'col9', width: 17, style: { numFmt: '#,##0.###' } },
    { key: 'col10', width: 38 },
  ];

  const titleRow = summarySheet.addRow([
    `DhaanyaOS — ${report.reportType} Stock Exchange & Total Stock Report`,
  ]);
  titleRow.font = { bold: true, size: 13, color: { argb: 'FF15548A' } };
  titleRow.commit();

  summarySheet
    .addRow([
      `Business: ${report.businessName}`,
      `Period: ${report.periodLabel}`,
      `Range: ${report.periodStartDate} to ${report.periodEndDate}`,
    ])
    .commit();
  summarySheet
    .addRow([
      `Scheduled Window (IST): ${report.scheduledForIst}`,
      `Generated At (IST): ${report.generatedAtIst}`,
      `Trigger: ${report.triggerSource}`,
    ])
    .commit();
  summarySheet.addRow([]).commit();

  const kpiHeader = summarySheet.addRow(['Report Metric', 'Value']);
  kpiHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  kpiHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15548A' } };
  kpiHeader.commit();

  const kpiRows: Array<[string, number | string]> = [
    ['Approved Stock Movements (Employee)', report.summary.approvedMovementCount],
    ['Owner Direct Stock Entries', report.summary.directEntryCount],
    ['Reversal Transactions', report.summary.reversalCount],
    ['Opening Total Stock (kg)', report.summary.openingTotalStockKg],
    ['Total Period Inward (kg)', report.summary.totalInwardKg],
    ['Total Period Outward (kg)', report.summary.totalOutwardKg],
    ['Net Stock Exchange (kg)', report.summary.netChangeKg],
    ['Current Total Stock After Changes (kg)', report.summary.closingTotalStockKg],
    [
      'Current Total Stock After Changes (Tonnes)',
      Math.round((report.summary.closingTotalStockKg / 1000) * 1000) / 1000,
    ],
  ];
  for (const kpi of kpiRows) {
    summarySheet.addRow(kpi).commit();
  }

  summarySheet.addRow([]).commit();

  const balanceTitle = summarySheet.addRow(['Warehouse & Commodity Current Stock (After Changes)']);
  balanceTitle.font = { bold: true, size: 11, color: { argb: 'FF15548A' } };
  balanceTitle.commit();

  const balanceHeader = summarySheet.addRow([
    'Warehouse',
    'Warehouse Code',
    'Commodity',
    'Opening Stock (kg)',
    'Period Inward (kg)',
    'Period Outward (kg)',
    'Net Change (kg)',
    'Current Stock (kg)',
    'Current Stock (T)',
    'Last Movement By (Doc # · IST)',
  ]);
  balanceHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  balanceHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15548A' } };
  balanceHeader.commit();

  for (const row of report.warehouseBalances) {
    const lastMovedText = row.lastActorName
      ? `${formatActorDisplay(row.lastActorName, row.lastActorRole, row.lastActorEmployeeCode)}${row.lastDocumentNumber ? ` · ${row.lastDocumentNumber}` : ''}${row.lastMovedAtIst ? ` · ${row.lastMovedAtIst}` : ''}`
      : 'No recorded movements';

    summarySheet
      .addRow([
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
      ])
      .commit();
  }

  summarySheet.addRow([]).commit();

  const actorsTitle = summarySheet.addRow(['Stock Movements by Person (Entered / Submitted By)']);
  actorsTitle.font = { bold: true, size: 11, color: { argb: 'FF15548A' } };
  actorsTitle.commit();

  const actorsHeader = summarySheet.addRow([
    'Entered By',
    'Role',
    'Employee Code',
    'Approved Movements',
    'Owner Direct Entries',
    'Reversals',
    'Total Inward (kg)',
    'Total Outward (kg)',
    'Net Change (kg)',
  ]);
  actorsHeader.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  actorsHeader.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15548A' } };
  actorsHeader.commit();

  if ((report.actorSummaries || []).length === 0) {
    summarySheet.addRow(['No stock movements recorded during this period.']).commit();
  } else {
    for (const actor of report.actorSummaries) {
      summarySheet
        .addRow([
          actor.actorName,
          actor.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin',
          actor.employeeCode || '',
          actor.approvedMovementCount,
          actor.directEntryCount,
          actor.reversalCount,
          actor.totalInwardKg,
          actor.totalOutwardKg,
          actor.netChangeKg,
        ])
        .commit();
    }
  }

  summarySheet.commit();

  // Sheet 2: Stock Movements (Complete Audit, User & Logistics Details)
  const movementsSheet = workbook.addWorksheet('Stock Movements');
  movementsSheet.columns = [
    { header: 'Posted At (IST)', key: 'postedAtIst', width: 24 },
    { header: 'Tx Date', key: 'txDate', width: 13 },
    { header: 'Document #', key: 'doc', width: 18 },
    { header: 'Source', key: 'source', width: 24 },
    { header: 'Reversal Of Doc #', key: 'reversalOf', width: 18 },
    { header: 'Warehouse', key: 'warehouse', width: 24 },
    { header: 'Type', key: 'type', width: 12 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Entered By', key: 'actor', width: 24 },
    { header: 'Role', key: 'role', width: 15 },
    { header: 'Employee Code', key: 'empCode', width: 16 },
    { header: 'Submitted At (IST)', key: 'submittedAt', width: 24 },
    { header: 'Commodity', key: 'commodity', width: 20 },
    { header: 'Quantity', key: 'qty', width: 12, style: { numFmt: '#,##0.###' } },
    { header: 'Unit', key: 'unit', width: 14 },
    { header: 'Bag Weight (kg)', key: 'bagWeightKg', width: 15, style: { numFmt: '#,##0.###' } },
    { header: 'Normalized Qty (kg)', key: 'normKg', width: 18, style: { numFmt: '#,##0.###' } },
    { header: 'Signed Qty (kg)', key: 'signedKg', width: 16, style: { numFmt: '#,##0.###' } },
    { header: 'Unit Price (INR)', key: 'pricePerUnit', width: 16, style: { numFmt: '#,##0.####' } },
    { header: 'Price Unit', key: 'priceUnit', width: 14 },
    { header: 'Line Value (INR)', key: 'lineValue', width: 18, style: { numFmt: '#,##0.00' } },
    { header: 'Supplier / Customer', key: 'party', width: 24 },
    { header: 'Party City', key: 'partyCity', width: 18 },
    { header: 'Vehicle Number', key: 'vehicle', width: 16 },
    { header: 'Reference #', key: 'reference', width: 18 },
    { header: 'Notes', key: 'notes', width: 32 },
  ];

  movementsSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  movementsSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF15548A' } };
  movementsSheet.getRow(1).commit();

  for (const mv of report.movements) {
    const items = mv.items.length > 0 ? mv.items : [null];
    const roleLabel = mv.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin';
    for (const item of items) {
      movementsSheet
        .addRow([
          mv.postedAtIst,
          mv.transactionDate,
          mv.documentNumber,
          formatSourceLabel(mv.source),
          mv.reversalOfDocumentNumber || '',
          `${mv.warehouseName}${mv.warehouseCode ? ` (${mv.warehouseCode})` : ''}`,
          mv.transactionType,
          mv.status,
          mv.actorName,
          roleLabel,
          mv.actorEmployeeCode || '',
          mv.submittedAtIst || '',
          item?.commodityName || '',
          item?.enteredQuantity ?? '',
          item?.enteredUnit || '',
          item?.bagWeightKg ?? '',
          item?.quantityKg ?? '',
          item?.signedQuantityKg ?? mv.netQuantityKg,
          item?.pricePerUnit ?? '',
          item?.priceUnit || '',
          item?.lineTotalPrice ?? '',
          mv.partyName || '',
          mv.partyCity || '',
          mv.vehicleNumber || '',
          mv.referenceNumber || '',
          mv.notes || '',
        ])
        .commit();
    }
  }

  movementsSheet.commit();
  await workbook.commit();
}

/**
 * Streams a DhaanyaOS-branded landscape A4 PDF report containing KPI summary,
 * ending stock balances with Last Movement By, per-user movement breakdown,
 * and itemized approved movements + owner direct entries.
 */
export function streamStockReportPdf(res: Response, report: StockReportDetail): void {
  const balanceBody: string[][] = [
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
            ? `${formatActorDisplay(b.lastActorName, b.lastActorRole, b.lastActorEmployeeCode)}${b.lastDocumentNumber ? `\n${b.lastDocumentNumber}` : ''}${b.lastMovedAtIst ? ` · ${b.lastMovedAtIst}` : ''}`
            : '—',
        ])
      : [['No warehouse commodity balances recorded yet.', '', '', '', '', '', '', '', '']]),
  ];

  const actorSummaryBody: string[][] = [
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
          `${a.actorRole === 'EMPLOYEE' ? 'Employee' : 'Owner / Admin'}${a.employeeCode ? ` (${a.employeeCode})` : ''}`,
          String(a.approvedMovementCount),
          String(a.directEntryCount),
          String(a.reversalCount),
          formatKgTonnes(a.totalInwardKg),
          formatKgTonnes(a.totalOutwardKg),
          formatKgTonnes(a.netChangeKg),
        ])
      : [['No stock movements recorded during this period.', '', '', '', '', '', '', '']]),
  ];

  const movementRows: string[][] = [
    [
      'Tx Date & Posted (IST)',
      'Document & Source',
      'Entered By & Warehouse',
      'Commodity & Weight Details',
      'Pricing & Value (INR)',
      'Party, Vehicle, Ref & Notes',
    ],
    ...(report.movements.length > 0
      ? report.movements.flatMap((mv) => {
          const items = mv.items.length > 0 ? mv.items : [null];
          const dateColumn = [
            `Tx Date: ${mv.transactionDate}`,
            `Posted: ${mv.postedAtIst}`,
            ...(mv.submittedAtIst ? [`Submitted: ${mv.submittedAtIst}`] : []),
          ].join('\n');
          const docColumn = [
            `${mv.documentNumber} (${mv.transactionType})`,
            mv.source === 'OWNER_DIRECT_ENTRY' ? 'Posted (Direct) — Owner' : formatSourceLabel(mv.source),
            `Status: ${mv.status}${mv.reversalOfDocumentNumber ? ` · Rev of ${mv.reversalOfDocumentNumber}` : ''}`,
          ].join('\n');
          const warehouseActorColumn = [
            `Entered by: ${formatActorDisplay(mv.actorName, mv.actorRole, mv.actorEmployeeCode)}`,
            `Warehouse: ${mv.warehouseName}${mv.warehouseCode ? ` (${mv.warehouseCode})` : ''}`,
          ].join('\n');
          const partyPrefix =
            mv.supplierName || mv.transactionType === 'INWARD' ? 'Supplier' : 'Customer';
          const partyDisplay = mv.partyName
            ? `${partyPrefix}: ${mv.partyName}${mv.partyCity ? ` (${mv.partyCity})` : ''}`
            : '';
          const logisticsColumn = [
            partyDisplay,
            mv.vehicleNumber ? `Vehicle: ${mv.vehicleNumber}` : '',
            mv.referenceNumber ? `Ref: ${mv.referenceNumber}` : '',
            mv.notes ? `Notes: ${mv.notes}` : '',
          ]
            .filter(Boolean)
            .join('\n') || '—';

          return items.map((item) => {
            const qtyDisplay = item
              ? [
                  item.commodityName,
                  `${item.enteredQuantity} ${item.enteredUnit}${item.bagWeightKg !== null ? ` (${item.bagWeightKg} kg/bag)` : ''}`,
                  `Norm: ${formatKgTonnes(item.quantityKg)} | Signed: ${item.signedQuantityKg >= 0 ? '+' : ''}${item.signedQuantityKg} kg`,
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

            return [
              dateColumn,
              docColumn,
              warehouseActorColumn,
              qtyDisplay,
              priceDisplay,
              logisticsColumn,
            ];
          });
        })
      : [['No stock movements or direct entries during this period.', '', '', '', '', '']]),
  ];

  const definition = {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [24, 26, 24, 26],
    defaultStyle: { font: 'Roboto', fontSize: 6.8 },
    content: [
      {
        text: `${report.reportType} Stock Exchange & Total Stock Report`,
        style: 'title',
      },
      {
        text: `Business: ${report.businessName}   |   Period: ${report.periodLabel} (${report.periodStartDate} to ${report.periodEndDate})`,
        style: 'subtitle',
      },
      {
        text: `Scheduled Cutoff: ${report.scheduledForIst}   |   Generated: ${report.generatedAtIst}   |   Trigger: ${report.triggerSource}`,
        style: 'metadata',
      },
      {
        table: {
          headerRows: 1,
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
        margin: [0, 4, 0, 10],
      },
      {
        text: 'Current Stock After Changes (Warehouse, Commodity & Last Movement By)',
        style: 'sectionHeader',
      },
      {
        table: {
          headerRows: 1,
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
          widths: [104, 104, 128, 134, 96, '*'],
          body: movementRows,
        },
        layout: 'lightHorizontalLines',
      },
    ],
    styles: {
      title: { fontSize: 13, bold: true, color: '#15548A', margin: [0, 0, 0, 3] },
      subtitle: { fontSize: 8.5, bold: true, color: '#202B36', margin: [0, 0, 0, 2] },
      metadata: { fontSize: 7, color: '#64748B', margin: [0, 0, 0, 6] },
      sectionHeader: { fontSize: 9.5, bold: true, color: '#15548A', margin: [0, 4, 0, 4] },
    },
  } satisfies Parameters<PdfPrinter['createPdfKitDocument']>[0];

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
