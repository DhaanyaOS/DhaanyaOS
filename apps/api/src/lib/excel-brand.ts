import ExcelJS from 'exceljs';
import { DHAANYAOS_WORDMARK_DATA_URL } from './pdf-brand.js';

export const EXCEL_COLORS = {
  brandNavy: 'FF15548A',
  darkSlate: 'FF0F172A',
  mutedSlate: 'FF475569',
  subtleSlate: 'FF64748B',
  kpiBg: 'FFF1F5F9',
  zebraBg: 'FFF8FAFC',
  white: 'FFFFFFFF',
  totalBg: 'FFEFF6FF',
  borderLight: 'FFCBD5E1',
  borderDark: 'FF475569',
  inwardGreen: 'FF166534',
  outwardRed: 'FF991B1B',
  pendingAmber: 'FF92400E',
} as const;

export const EXCEL_NUM_FMTS = {
  integer: '#,##0',
  qty: '#,##0.###',
  signedQty: '+#,##0.###;-#,##0.###;0',
  tonnes: '#,##0.000',
  unitPrice: '"INR "#,##0.####',
  inr: '"INR "#,##0.00',
  date: 'yyyy-mm-dd',
} as const;

const WORDMARK_ASPECT_RATIO = 2251 / 616;
const workbookLogoImageCache = new WeakMap<ExcelJS.Workbook, number>();

function getWordmarkDataUrl(): string | null {
  return DHAANYAOS_WORDMARK_DATA_URL || null;
}

function getOrAddWordmarkImageId(workbook: ExcelJS.Workbook): number | null {
  const cached = workbookLogoImageCache.get(workbook);
  if (cached !== undefined) return cached;
  const dataUrl = getWordmarkDataUrl();
  if (!dataUrl) return null;
  const imageId = workbook.addImage({
    base64: dataUrl,
    extension: 'jpeg',
  });
  workbookLogoImageCache.set(workbook, imageId);
  return imageId;
}

const EMU_PER_PIXEL = 9525;
const EMU_PER_POINT = 12700;

function computeNativeLogoAnchors(
  worksheet: ExcelJS.Worksheet,
  logoColSpan: number,
  rowHeightPt: number
): { tl: ExcelJS.IAnchor; br: ExcelJS.IAnchor } {
  const rowHeightPx = Math.round(rowHeightPt * (EMU_PER_POINT / EMU_PER_PIXEL));
  const topPadPx = 6;
  const bottomPadPx = 6;
  const maxHeightPx = Math.max(28, rowHeightPx - topPadPx - bottomPadPx);
  const startPx = 6;

  let totalSpanPx = 0;
  const colWidthsPx: number[] = [];
  for (let c = 1; c <= logoColSpan; c += 1) {
    const rawWidth = worksheet.getColumn(c).width;
    const charWidth = typeof rawWidth === 'number' && rawWidth > 0 ? rawWidth : 10;
    const colPx = Math.round(charWidth * 7 + 5);
    colWidthsPx.push(colPx);
    totalSpanPx += colPx;
  }

  const maxAllowedWidthPx = Math.max(80, totalSpanPx - startPx - 4);
  const idealWidthPx = Math.round(maxHeightPx * WORDMARK_ASPECT_RATIO);
  const targetWidthPx = Math.min(idealWidthPx, maxAllowedWidthPx);
  const targetHeightPx = Math.round(targetWidthPx / WORDMARK_ASPECT_RATIO);
  const finalTopPadPx = Math.max(4, Math.round((rowHeightPx - targetHeightPx) / 2));

  const desiredEndPx = startPx + targetWidthPx;
  let endCol = 0;
  let endColOffPx = desiredEndPx;
  let accumPx = 0;

  for (let idx = 0; idx < colWidthsPx.length; idx += 1) {
    const colPx = colWidthsPx[idx];
    if (desiredEndPx <= accumPx + colPx || idx === colWidthsPx.length - 1) {
      endCol = idx;
      endColOffPx = Math.max(8, Math.min(colPx - 4, desiredEndPx - accumPx));
      break;
    }
    accumPx += colPx;
  }

  return {
    tl: {
      col: 0,
      row: 0,
      nativeCol: 0,
      nativeColOff: startPx * EMU_PER_PIXEL,
      nativeRow: 0,
      nativeRowOff: finalTopPadPx * EMU_PER_PIXEL,
    },
    br: {
      col: endCol,
      row: 0,
      nativeCol: endCol,
      nativeColOff: endColOffPx * EMU_PER_PIXEL,
      nativeRow: 0,
      nativeRowOff: (finalTopPadPx + targetHeightPx) * EMU_PER_PIXEL,
    },
  };
}

export function createBrandedWorkbook(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'DhaanyaOS';
  workbook.lastModifiedBy = 'DhaanyaOS';
  workbook.created = new Date();
  workbook.modified = new Date();
  return workbook;
}

export function configureLandscapeSheet(
  worksheet: ExcelJS.Worksheet,
  freezeRowNumber?: number
): void {
  worksheet.pageSetup = {
    orientation: 'landscape',
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.35,
      right: 0.35,
      top: 0.4,
      bottom: 0.4,
      header: 0.2,
      footer: 0.2,
    },
  };
  if (freezeRowNumber && freezeRowNumber > 0) {
    worksheet.views = [{ state: 'frozen', ySplit: freezeRowNumber, showGridLines: true }];
  } else {
    worksheet.views = [{ showGridLines: true }];
  }
}

export interface BrandedExcelHeaderOptions {
  title: string;
  totalCols: number;
  logoColSpan?: number;
  metaRows: Array<Array<{ label: string; value: string }>>;
}

/**
 * Adds the DhaanyaOS wordmark logo top-left, centered navy title across the remaining header columns,
 * bottom divider line, and structured metadata rows. Returns the next available 1-based row number.
 */
export function addBrandedExcelHeader(
  workbook: ExcelJS.Workbook,
  worksheet: ExcelJS.Worksheet,
  options: BrandedExcelHeaderOptions
): number {
  const { title, totalCols, metaRows } = options;
  const logoColSpan = Math.min(Math.max(options.logoColSpan ?? 2, 1), Math.max(totalCols - 1, 1));

  // Ensure Col 1 & Col 2 have explicit non-default widths so ExcelJS writes <col> XML nodes
  // (width === 9 is ExcelJS's DEFAULT_COLUMN_WIDTH and omits <col> in XML).
  const col1 = worksheet.getColumn(1);
  if (!col1.width || col1.width <= 9) {
    col1.width = 10;
  }
  if (logoColSpan >= 2) {
    const col2 = worksheet.getColumn(2);
    if (!col2.width || col2.width < 17) {
      col2.width = 17;
    }
  }

  const rowHeightPt = 48;
  const titleRow = worksheet.getRow(1);
  titleRow.height = rowHeightPt;

  const imageId = getOrAddWordmarkImageId(workbook);
  if (imageId !== null) {
    const { tl, br } = computeNativeLogoAnchors(worksheet, logoColSpan, rowHeightPt);
    // Use twoCellAnchor with exact EMU coordinates so every Excel/Google/LibreOffice/WPS sheet renders the logo crisp
    worksheet.addImage(imageId, {
      tl: tl as unknown as ExcelJS.Anchor,
      br: br as unknown as ExcelJS.Anchor,
      editAs: 'oneCell',
    });
  } else {
    titleRow.getCell(1).value = 'DhaanyaOS';
    titleRow.getCell(1).font = { bold: true, size: 13, color: { argb: EXCEL_COLORS.brandNavy } };
    titleRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
  }

  for (let c = 1; c <= logoColSpan; c += 1) {
    titleRow.getCell(c).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_COLORS.white },
    };
  }

  if (logoColSpan > 1) {
    worksheet.mergeCells(1, 1, 1, logoColSpan);
  }

  const titleStartCol = logoColSpan + 1;
  if (totalCols >= titleStartCol) {
    if (totalCols > titleStartCol) {
      worksheet.mergeCells(1, titleStartCol, 1, totalCols);
    }
    const titleCell = titleRow.getCell(titleStartCol);
    titleCell.value = title;
    titleCell.font = { bold: true, size: 15, color: { argb: EXCEL_COLORS.brandNavy } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  for (let c = 1; c <= totalCols; c += 1) {
    titleRow.getCell(c).border = {
      bottom: { style: 'medium', color: { argb: EXCEL_COLORS.borderLight } },
    };
  }

  let currentRow = 2;
  for (const rowItems of metaRows) {
    if (rowItems.length === 0) continue;
    const row = worksheet.getRow(currentRow);
    row.height = 20;

    // Distribute items cleanly across available columns without clutter
    const colsPerItem = Math.max(1, Math.floor(totalCols / rowItems.length));
    let colCursor = 1;
    rowItems.forEach((item, index) => {
      const spanEnd =
        index === rowItems.length - 1
          ? totalCols
          : Math.min(totalCols, colCursor + colsPerItem - 1);
      if (spanEnd > colCursor) {
        worksheet.mergeCells(currentRow, colCursor, currentRow, spanEnd);
      }
      const cell = row.getCell(colCursor);
      cell.value = {
        richText: [
          {
            text: `${item.label}: `,
            font: { bold: true, size: 10, color: { argb: EXCEL_COLORS.mutedSlate } },
          },
          {
            text: item.value,
            font: { bold: false, size: 10, color: { argb: EXCEL_COLORS.darkSlate } },
          },
        ],
      };
      cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      colCursor = spanEnd + 1;
    });

    currentRow += 1;
  }

  // Blank spacer row
  worksheet.getRow(currentRow).height = 8;
  return currentRow + 1;
}

export interface ExcelKpiItem {
  label: string;
  value: string | number;
  numFmt?: string;
  colorArgb?: string;
}

/**
 * Adds a 6-column KPI summary strip spanning `totalCols` evenly.
 * Returns the next available 1-based row number.
 */
export function addExcelKpiStrip(
  worksheet: ExcelJS.Worksheet,
  startRow: number,
  totalCols: number,
  kpis: ExcelKpiItem[]
): number {
  if (kpis.length === 0) return startRow;

  const labelRow = worksheet.getRow(startRow);
  const valueRow = worksheet.getRow(startRow + 1);
  labelRow.height = 20;
  valueRow.height = 22;

  const baseSpan = Math.floor(totalCols / kpis.length);
  const extraCols = totalCols % kpis.length;
  let colCursor = 1;

  kpis.forEach((kpi, idx) => {
    const span = Math.max(1, baseSpan + (idx < extraCols ? 1 : 0));
    const endCol = Math.min(totalCols, colCursor + span - 1);

    if (endCol > colCursor) {
      worksheet.mergeCells(startRow, colCursor, startRow, endCol);
      worksheet.mergeCells(startRow + 1, colCursor, startRow + 1, endCol);
    }

    const lCell = labelRow.getCell(colCursor);
    lCell.value = kpi.label;
    lCell.font = { bold: true, size: 9, color: { argb: EXCEL_COLORS.mutedSlate } };
    lCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    const vCell = valueRow.getCell(colCursor);
    vCell.value = kpi.value;
    vCell.font = {
      bold: true,
      size: 11,
      color: { argb: kpi.colorArgb || EXCEL_COLORS.darkSlate },
    };
    if (kpi.numFmt) {
      vCell.numFmt = kpi.numFmt;
    }
    vCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    for (let c = colCursor; c <= endCol; c += 1) {
      labelRow.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: EXCEL_COLORS.kpiBg },
      };
      labelRow.getCell(c).border = {
        top: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
        bottom: { style: 'medium', color: { argb: EXCEL_COLORS.darkSlate } },
      };
      valueRow.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: EXCEL_COLORS.white },
      };
      valueRow.getCell(c).border = {
        bottom: { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } },
      };
    }

    colCursor = endCol + 1;
  });

  worksheet.getRow(startRow + 2).height = 10;
  return startRow + 3;
}

export function addExcelSectionTitle(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  totalCols: number,
  title: string
): number {
  const row = worksheet.getRow(rowNumber);
  row.height = 24;
  if (totalCols > 1) {
    worksheet.mergeCells(rowNumber, 1, rowNumber, totalCols);
  }
  const cell = row.getCell(1);
  cell.value = title;
  cell.font = { bold: true, size: 11.5, color: { argb: EXCEL_COLORS.brandNavy } };
  cell.alignment = { horizontal: 'left', vertical: 'middle' };
  return rowNumber + 1;
}

export function addStyledTableHeaderRow(
  worksheet: ExcelJS.Worksheet,
  rowNumber: number,
  headers: string[],
  rightAlignedCols: number[] = []
): ExcelJS.Row {
  const row = worksheet.getRow(rowNumber);
  row.height = 26;
  const rightSet = new Set(rightAlignedCols);

  headers.forEach((header, idx) => {
    const col = idx + 1;
    const cell = row.getCell(col);
    cell.value = header;
    cell.font = { bold: true, size: 10, color: { argb: EXCEL_COLORS.white } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_COLORS.brandNavy },
    };
    cell.alignment = {
      horizontal: rightSet.has(col) ? 'right' : 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: EXCEL_COLORS.brandNavy } },
      bottom: { style: 'medium', color: { argb: EXCEL_COLORS.darkSlate } },
      right: { style: 'hair', color: { argb: 'FF2E6DA4' } },
    };
  });

  return row;
}

export function styleDataRow(
  row: ExcelJS.Row,
  totalCols: number,
  options: {
    zebra?: boolean;
    isInternalItemBreak?: boolean;
    isEntryEnd?: boolean;
    rightAlignedCols?: number[];
    centerAlignedCols?: number[];
  } = {}
): void {
  const rightSet = new Set(options.rightAlignedCols || []);
  const centerSet = new Set(options.centerAlignedCols || []);
  const bg = options.zebra ? EXCEL_COLORS.zebraBg : EXCEL_COLORS.white;

  const bottomBorder: Partial<ExcelJS.Border> = options.isInternalItemBreak
    ? { style: 'thin', color: { argb: EXCEL_COLORS.borderDark } }
    : options.isEntryEnd
      ? { style: 'thin', color: { argb: EXCEL_COLORS.borderLight } }
      : { style: 'hair', color: { argb: EXCEL_COLORS.borderLight } };

  for (let c = 1; c <= totalCols; c += 1) {
    const cell = row.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: bg },
    };
    if (!cell.font) {
      cell.font = { size: 10, color: { argb: EXCEL_COLORS.darkSlate } };
    } else if (!cell.font.size) {
      cell.font = { ...cell.font, size: 10 };
    }
    cell.alignment = {
      horizontal: rightSet.has(c) ? 'right' : centerSet.has(c) ? 'center' : 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      bottom: bottomBorder,
      right: { style: 'hair', color: { argb: 'FFE2E8F0' } },
    };
  }
}

export function styleTotalFooterRow(
  row: ExcelJS.Row,
  totalCols: number,
  rightAlignedCols: number[] = []
): void {
  row.height = 24;
  const rightSet = new Set(rightAlignedCols);

  for (let c = 1; c <= totalCols; c += 1) {
    const cell = row.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: EXCEL_COLORS.totalBg },
    };
    cell.font = {
      bold: true,
      size: 10,
      color: { argb: c === 1 ? EXCEL_COLORS.brandNavy : EXCEL_COLORS.darkSlate },
    };
    cell.alignment = {
      horizontal: rightSet.has(c) ? 'right' : 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'medium', color: { argb: EXCEL_COLORS.brandNavy } },
      bottom: { style: 'double', color: { argb: EXCEL_COLORS.brandNavy } },
    };
  }
}

export function setExcelContentDisposition(res: { setHeader: (k: string, v: string) => void }, filename: string): void {
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
}
