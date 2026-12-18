import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { Column, Content, StyleDictionary, TableCell, TableLayout } from 'pdfmake/interfaces.js';
import PdfPrinter from 'pdfmake';

const require = createRequire(import.meta.url);
const pdfVirtualFonts: Record<string, string> = require('pdfmake/build/vfs_fonts.js');
const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));

function loadImageDataUrl(
  candidates: string[],
  mimeType: 'image/png' | 'image/jpeg'
): string | null {
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const buffer = fs.readFileSync(candidate);
        return `data:${mimeType};base64,${buffer.toString('base64')}`;
      }
    } catch {
      // Try next candidate path
    }
  }
  return null;
}

export const DHAANYAOS_WORDMARK_DATA_URL = loadImageDataUrl(
  [
    path.resolve(CURRENT_DIR, '../../assets/dhaanyaos-wordmark.jpg'),
    path.resolve(process.cwd(), 'apps/api/assets/dhaanyaos-wordmark.jpg'),
    path.resolve(process.cwd(), 'assets/dhaanyaos-wordmark.jpg'),
  ],
  'image/jpeg'
);

export const DHAANYAOS_LOGO_DATA_URL = loadImageDataUrl(
  [
    path.resolve(CURRENT_DIR, '../../../web/public/brand/dhaanyaos-logo.png'),
    path.resolve(process.cwd(), 'apps/web/public/brand/dhaanyaos-logo.png'),
    path.resolve(process.cwd(), '../web/public/brand/dhaanyaos-logo.png'),
  ],
  'image/png'
);

export const pdfPrinter = new PdfPrinter({
  Roboto: {
    normal: Buffer.from(pdfVirtualFonts['Roboto-Regular.ttf'], 'base64'),
    bold: Buffer.from(pdfVirtualFonts['Roboto-Medium.ttf'], 'base64'),
    italics: Buffer.from(pdfVirtualFonts['Roboto-Italic.ttf'], 'base64'),
    bolditalics: Buffer.from(pdfVirtualFonts['Roboto-MediumItalic.ttf'], 'base64'),
  },
});

export const SHARED_PDF_STYLES: StyleDictionary = {
  brandName: { fontSize: 16, bold: true, color: '#15548A' },
  title: { fontSize: 13.5, bold: true, color: '#15548A' },
  metaLine: { fontSize: 8, color: '#202B36', margin: [0, 0, 0, 2.5] },
  sectionHeader: { fontSize: 9.5, bold: true, color: '#15548A', margin: [0, 4, 0, 4] },
};

export function stripIstSuffix(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\s*\(IST\)/gi, '').replace(/\s+\bIST\b/gi, '').trim();
}

export function formatPdfTimestamp(input: string | Date | null | undefined): string {
  if (!input) return '—';
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) {
    return stripIstSuffix(String(input));
  }
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatKgTonnes(kg: number): string {
  const rounded = Math.round(kg * 1000) / 1000;
  const tonnes = Math.round((rounded / 1000) * 1000) / 1000;
  return `${rounded.toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg (${tonnes.toFixed(3)} T)`;
}

export function formatInr(value: number): string {
  return `INR ${value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatActorRoleLabel(
  role: 'EMPLOYEE' | 'OWNER_ADMIN' | null | undefined,
  ownerLabel = 'Owner'
): string {
  return role === 'EMPLOYEE' ? 'Employee' : ownerLabel;
}

export function formatActorDisplay(
  name: string | null | undefined,
  role: 'EMPLOYEE' | 'OWNER_ADMIN' | null | undefined,
  employeeCode?: string | null,
  ownerLabel = 'Owner'
): string {
  if (!name) return '—';
  const roleLabel = formatActorRoleLabel(role, ownerLabel);
  const trimmedName = name.trim();
  const isGenericOwnerName =
    trimmedName.toLowerCase() === 'owner / admin' || trimmedName.toLowerCase() === 'owner/admin';
  const displayName = isGenericOwnerName ? ownerLabel : trimmedName;
  if (displayName.toLowerCase() === roleLabel.toLowerCase() && !employeeCode) {
    return displayName;
  }
  return employeeCode ? `${displayName} (${roleLabel} · ${employeeCode})` : `${displayName} (${roleLabel})`;
}

export function computePdfLineTotalPrice(
  enteredQuantity: number,
  enteredUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG',
  quantityKg: number,
  pricePerUnit: number | null | undefined,
  priceUnit: 'KG' | 'QUINTAL' | 'METRIC_TONNE' | 'BAG' | null | undefined
): number | null {
  if (pricePerUnit === null || pricePerUnit === undefined || !Number.isFinite(pricePerUnit) || pricePerUnit <= 0 || !priceUnit) {
    return null;
  }
  let qtyInPriceUnit: number | null = null;
  if (priceUnit === 'KG') qtyInPriceUnit = quantityKg;
  else if (priceUnit === 'QUINTAL') qtyInPriceUnit = quantityKg / 100;
  else if (priceUnit === 'METRIC_TONNE') qtyInPriceUnit = quantityKg / 1000;
  else if (priceUnit === 'BAG') qtyInPriceUnit = enteredUnit === 'BAG' ? enteredQuantity : null;

  if (qtyInPriceUnit === null || !Number.isFinite(qtyInPriceUnit)) return null;
  return Math.round(qtyInPriceUnit * pricePerUnit * 100) / 100;
}

/**
 * Renders the top-left DhaanyaOS wordmark + centered report title + horizontal rule
 * shared by all landscape A4 DhaanyaOS PDF reports.
 */
export function buildBrandHeaderSection(centeredTitle: string): Content[] {
  const brandHeaderLeft: Column = DHAANYAOS_WORDMARK_DATA_URL
    ? {
      width: 145,
      image: DHAANYAOS_WORDMARK_DATA_URL,
      fit: [118, 46],
    }
    : DHAANYAOS_LOGO_DATA_URL
      ? {
        width: 165,
        image: DHAANYAOS_WORDMARK_DATA_URL,
        fit: [154, 42],
      }
    : DHAANYAOS_LOGO_DATA_URL
      ? {
          width: 165,
          columns: [
            { image: DHAANYAOS_LOGO_DATA_URL, width: 32, height: 32 },
            { text: 'DhaanyaOS', style: 'brandName', margin: [8, 7, 0, 0] },
          ],
        }
      : {
          width: 165,
          text: 'DhaanyaOS',
          style: 'brandName',
          margin: [0, 8, 0, 0],
        };

  return [
    {
      columns: [
        brandHeaderLeft,
        {
          width: '*',
          text: centeredTitle,
          style: 'title',
          alignment: 'center',
          margin: [0, 12, 0, 0],
        },
        { width: 165, text: '' },
      ],
      margin: [0, 0, 0, 4],
    },
    {
      canvas: [
        {
          type: 'line',
          x1: 0,
          y1: 0,
          x2: 793.89,
          y2: 0,
          lineWidth: 0.75,
          lineColor: '#CBD5E1',
        },
      ],
      margin: [0, 0, 0, 6],
    },
  ];
}

export const NESTED_ITEMS_TABLE_LAYOUT: TableLayout = {
  hLineWidth: (i, node) => (i > 0 && i < node.table.body.length ? 0.8 : 0),
  vLineWidth: () => 0,
  hLineColor: () => '#475569',
  paddingLeft: () => 4,
  paddingRight: () => 4,
  paddingTop: (i) => (i > 0 ? 4 : 2),
  paddingBottom: (i, node) => (i < node.table.body.length - 1 ? 4 : 2),
};

/**
 * Wraps multiple commodity + price rows inside a single unbreakable colSpan: 2 cell
 * separated by crisp dark dividers so an entire entry stays together across page breaks.
 */
export function buildNestedItemsTableCell(
  itemRows: Array<[string, string]>,
  widths: [number, number] = [152, 104]
): TableCell {
  return {
    colSpan: 2,
    margin: [-4, -2, -4, -2],
    table: {
      dontBreakRows: true,
      widths,
      body: itemRows,
    },
    layout: NESTED_ITEMS_TABLE_LAYOUT,
  };
}
