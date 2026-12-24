import React from 'react';
import {
  StockActualWeightUnit,
  StockPriceUnit,
  StockTransactionSubmission,
  StockTransactionSubmissionItem,
  UnifiedStockHistoryEntry,
} from '../../lib/api';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import {
  calculateStockEntryLineTotalPrice,
  calculateStockEntryTotalPrice,
} from './stock-entry-totals';
import {
  computeActualWeightKg,
  computeEstimatedWeightKg,
  resolveItemWeights,
} from './stock-weights';

export type StockActionBadgeTone = 'emerald' | 'amber' | 'rose' | 'sky';

export interface StockActionSummaryLine {
  key: string;
  commodityName: string;
  enteredQuantity: number | string;
  enteredUnit: 'BAG' | 'KG' | 'QUINTAL' | 'METRIC_TONNE';
  bagWeightKg?: number | string | null;
  actualWeight?: number | string | null;
  actualWeightUnit?: StockActualWeightUnit | null;
  pricePerUnit?: number | string | null;
  priceUnit?: StockPriceUnit | null;
  effectiveWeightKg: number | null;
  lineTotalPrice: number | null;
}

export interface StockActionSummaryData {
  actionLabel: string;
  actionBadgeTone?: StockActionBadgeTone;
  transactionType: 'INWARD' | 'OUTWARD';
  transactionDate: string;
  warehouseName: string;
  documentNumber?: string | null;
  actorName?: string | null;
  referenceNumber?: string | null;
  partyText?: string | null;
  vehicleNumber?: string | null;
  noteOrReasonLabel?: string | null;
  noteOrReasonText?: string | null;
  noteOrReasonTone?: 'neutral' | 'amber' | 'rose';
  totalEffectiveKg: number | null;
  totalPrice: number | null;
  lines: StockActionSummaryLine[];
}

export interface DraftStockSummaryLineInput {
  key?: string;
  commodityId: string;
  quantity: string;
  unit: 'BAG' | 'KG' | 'QUINTAL' | 'METRIC_TONNE';
  bagWeightKg?: string | null;
  actualWeight?: string | null;
  actualWeightUnit?: StockActualWeightUnit | '' | null;
  pricePerUnit?: string | null;
  priceUnit?: StockPriceUnit | '' | null;
}

function formatPartyText(
  transactionType: 'INWARD' | 'OUTWARD',
  party: {
    senderName?: string | null;
    senderCity?: string | null;
    receiverName?: string | null;
    receiverCity?: string | null;
  },
  labels: { supplierLabel: string; customerLabel: string }
): string | null {
  if (transactionType === 'INWARD') {
    const name = party.senderName?.trim();
    const city = party.senderCity?.trim();
    if (!name && !city) return null;
    const combined = [name, city].filter(Boolean).join(', ');
    return `${labels.supplierLabel}: ${combined}`;
  }
  const name = party.receiverName?.trim();
  const city = party.receiverCity?.trim();
  if (!name && !city) return null;
  const combined = [name, city].filter(Boolean).join(', ');
  return `${labels.customerLabel}: ${combined}`;
}

export function buildStockSummaryFromFormLines(params: {
  actionLabel: string;
  actionBadgeTone?: StockActionBadgeTone;
  transactionType: 'INWARD' | 'OUTWARD';
  transactionDate: string;
  warehouseName: string;
  documentNumber?: string | null;
  actorName?: string | null;
  referenceNumber?: string | null;
  senderName?: string | null;
  senderCity?: string | null;
  receiverName?: string | null;
  receiverCity?: string | null;
  vehicleNumber?: string | null;
  noteOrReasonLabel?: string | null;
  noteOrReasonText?: string | null;
  noteOrReasonTone?: 'neutral' | 'amber' | 'rose';
  lines: DraftStockSummaryLineInput[];
  commodityNames: Map<string, string>;
  partyLabels: { supplierLabel: string; customerLabel: string };
}): StockActionSummaryData {
  const mappedLines: StockActionSummaryLine[] = params.lines.map((line, index) => {
    const actualWeightTrim = line.actualWeight?.trim() || '';
    const actualUnit = actualWeightTrim && line.actualWeightUnit ? line.actualWeightUnit : null;
    const priceTrim = line.pricePerUnit?.trim() || '';
    const priceUnit = priceTrim && line.priceUnit ? line.priceUnit : null;
    const bagKg = line.unit === 'BAG' ? line.bagWeightKg?.trim() || null : null;

    const estKg = computeEstimatedWeightKg(line.quantity, line.unit, bagKg);
    const actKg =
      actualWeightTrim && actualUnit ? computeActualWeightKg(actualWeightTrim, actualUnit) : null;
    const effectiveWeightKg = actKg ?? estKg;
    const lineTotalPrice = calculateStockEntryLineTotalPrice({
      enteredQuantity: line.quantity,
      enteredUnit: line.unit,
      bagWeightKg: bagKg,
      actualWeight: actualWeightTrim || null,
      actualWeightUnit: actualUnit,
      pricePerUnit: priceTrim || null,
      priceUnit,
    });

    return {
      key: line.key || `${line.commodityId}-${index}`,
      commodityName:
        params.commodityNames.get(line.commodityId) || line.commodityId.slice(0, 8),
      enteredQuantity: line.quantity,
      enteredUnit: line.unit,
      bagWeightKg: bagKg,
      actualWeight: actualWeightTrim || null,
      actualWeightUnit: actualUnit,
      pricePerUnit: priceTrim || null,
      priceUnit,
      effectiveWeightKg,
      lineTotalPrice,
    };
  });

  const totalEffectiveKg =
    mappedLines.length > 0 && mappedLines.every((l) => l.effectiveWeightKg !== null)
      ? mappedLines.reduce((sum, l) => sum + (l.effectiveWeightKg ?? 0), 0)
      : null;

  const totalPrice = calculateStockEntryTotalPrice(
    params.lines.map((line) => ({
      enteredQuantity: line.quantity,
      enteredUnit: line.unit,
      bagWeightKg: line.unit === 'BAG' ? line.bagWeightKg?.trim() || null : null,
      actualWeight: line.actualWeight?.trim() || null,
      actualWeightUnit:
        line.actualWeight?.trim() && line.actualWeightUnit ? line.actualWeightUnit : null,
      pricePerUnit: line.pricePerUnit?.trim() || null,
      priceUnit: line.pricePerUnit?.trim() && line.priceUnit ? line.priceUnit : null,
    }))
  );

  return {
    actionLabel: params.actionLabel,
    actionBadgeTone: params.actionBadgeTone,
    transactionType: params.transactionType,
    transactionDate: params.transactionDate,
    warehouseName: params.warehouseName,
    documentNumber: params.documentNumber || null,
    actorName: params.actorName || null,
    referenceNumber: params.referenceNumber?.trim() || null,
    partyText: formatPartyText(
      params.transactionType,
      {
        senderName: params.senderName,
        senderCity: params.senderCity,
        receiverName: params.receiverName,
        receiverCity: params.receiverCity,
      },
      params.partyLabels
    ),
    vehicleNumber: params.vehicleNumber?.trim() || null,
    noteOrReasonLabel: params.noteOrReasonLabel || null,
    noteOrReasonText: params.noteOrReasonText?.trim() || null,
    noteOrReasonTone: params.noteOrReasonTone || 'neutral',
    totalEffectiveKg,
    totalPrice,
    lines: mappedLines,
  };
}

export function buildStockSummaryFromSubmission(params: {
  actionLabel: string;
  actionBadgeTone?: StockActionBadgeTone;
  submission: StockTransactionSubmission;
  items: StockTransactionSubmissionItem[];
  warehouseName: string;
  commodityNames: Map<string, string>;
  actorName?: string | null;
  documentNumber?: string | null;
  noteOrReasonLabel?: string | null;
  noteOrReasonText?: string | null;
  noteOrReasonTone?: 'neutral' | 'amber' | 'rose';
  partyLabels: { supplierLabel: string; customerLabel: string };
}): StockActionSummaryData {
  const lineInputs = params.items.map((item) => ({
    enteredQuantity: String(item.entered_quantity),
    enteredUnit: item.entered_unit,
    bagWeightKg:
      item.bag_weight_kg === null || item.bag_weight_kg === undefined
        ? null
        : String(item.bag_weight_kg),
    actualWeight:
      item.actual_weight === null || item.actual_weight === undefined
        ? null
        : String(item.actual_weight),
    actualWeightUnit: item.actual_weight_unit ?? null,
    pricePerUnit:
      item.price_per_unit === null || item.price_per_unit === undefined
        ? null
        : String(item.price_per_unit),
    priceUnit: item.price_unit ?? null,
  }));

  const mappedLines: StockActionSummaryLine[] = params.items.map((item, index) => {
    const weights = resolveItemWeights(item);
    const lineTotalPrice = calculateStockEntryLineTotalPrice(lineInputs[index]);
    return {
      key: item.id || `${item.commodity_id}-${index}`,
      commodityName:
        params.commodityNames.get(item.commodity_id) || item.commodity_id.slice(0, 8),
      enteredQuantity: item.entered_quantity,
      enteredUnit: item.entered_unit,
      bagWeightKg: item.bag_weight_kg,
      actualWeight: item.actual_weight,
      actualWeightUnit: item.actual_weight_unit,
      pricePerUnit: item.price_per_unit,
      priceUnit: item.price_unit,
      effectiveWeightKg: weights.effectiveWeightKg,
      lineTotalPrice,
    };
  });

  const totalEffectiveKg =
    mappedLines.length > 0
      ? mappedLines.reduce((sum, l) => sum + (l.effectiveWeightKg ?? 0), 0)
      : null;

  const totalPrice = calculateStockEntryTotalPrice(lineInputs);

  return {
    actionLabel: params.actionLabel,
    actionBadgeTone: params.actionBadgeTone,
    transactionType: params.submission.transaction_type,
    transactionDate: params.submission.transaction_date,
    warehouseName: params.warehouseName,
    documentNumber: params.documentNumber || null,
    actorName: params.actorName || null,
    referenceNumber: params.submission.reference_number || null,
    partyText: formatPartyText(
      params.submission.transaction_type,
      {
        senderName: params.submission.sender_name,
        senderCity: params.submission.sender_city,
        receiverName: params.submission.receiver_name,
        receiverCity: params.submission.receiver_city,
      },
      params.partyLabels
    ),
    vehicleNumber: params.submission.vehicle_number || null,
    noteOrReasonLabel: params.noteOrReasonLabel || null,
    noteOrReasonText: params.noteOrReasonText?.trim() || null,
    noteOrReasonTone: params.noteOrReasonTone || 'neutral',
    totalEffectiveKg,
    totalPrice,
    lines: mappedLines,
  };
}

export function buildStockSummaryFromHistoryEntry(params: {
  actionLabel: string;
  actionBadgeTone?: StockActionBadgeTone;
  entry: UnifiedStockHistoryEntry;
  partyLabels: { supplierLabel: string; customerLabel: string };
}): StockActionSummaryData {
  const txType = params.entry.transactionType === 'OUTWARD' ? 'OUTWARD' : 'INWARD';
  const lineInputs = params.entry.items.map((item) => ({
    enteredQuantity: String(item.enteredQuantity),
    enteredUnit: item.enteredUnit,
    bagWeightKg:
      item.bagWeightKg === null || item.bagWeightKg === undefined
        ? null
        : String(item.bagWeightKg),
    actualWeight:
      item.actualWeight === null || item.actualWeight === undefined
        ? null
        : String(item.actualWeight),
    actualWeightUnit: item.actualWeightUnit ?? null,
    pricePerUnit:
      item.pricePerUnit === null || item.pricePerUnit === undefined
        ? null
        : String(item.pricePerUnit),
    priceUnit: item.priceUnit ?? null,
  }));

  const mappedLines: StockActionSummaryLine[] = params.entry.items.map((item, index) => {
    const lineTotalPrice = calculateStockEntryLineTotalPrice(lineInputs[index]);
    return {
      key: `${item.commodityId}-${index}`,
      commodityName: item.commodityName,
      enteredQuantity: item.enteredQuantity,
      enteredUnit: item.enteredUnit,
      bagWeightKg: item.bagWeightKg,
      actualWeight: item.actualWeight,
      actualWeightUnit: item.actualWeightUnit,
      pricePerUnit: item.pricePerUnit,
      priceUnit: item.priceUnit,
      effectiveWeightKg: item.effectiveWeightKg ?? item.quantityKg,
      lineTotalPrice,
    };
  });

  const totalEffectiveKg =
    mappedLines.length > 0
      ? mappedLines.reduce((sum, l) => sum + (l.effectiveWeightKg ?? 0), 0)
      : null;

  const totalPrice = calculateStockEntryTotalPrice(lineInputs);

  return {
    actionLabel: params.actionLabel,
    actionBadgeTone: params.actionBadgeTone,
    transactionType: txType,
    transactionDate: params.entry.transactionDate,
    warehouseName: params.entry.warehouseName,
    documentNumber: params.entry.documentNumber || null,
    actorName: params.entry.actorName || null,
    referenceNumber: params.entry.referenceNumber || null,
    partyText: formatPartyText(
      txType,
      {
        senderName: params.entry.senderName ?? params.entry.supplierName,
        senderCity: params.entry.senderCity,
        receiverName: params.entry.receiverName ?? params.entry.customerName,
        receiverCity: params.entry.receiverCity,
      },
      params.partyLabels
    ),
    vehicleNumber: params.entry.vehicleNumber || null,
    noteOrReasonLabel: null,
    noteOrReasonText: params.entry.notes || null,
    noteOrReasonTone: 'neutral',
    totalEffectiveKg,
    totalPrice,
    lines: mappedLines,
  };
}

function actionBadgeClasses(tone: StockActionBadgeTone = 'emerald'): string {
  switch (tone) {
    case 'amber':
      return 'border-[#F4B51B]/50 bg-[#F4B51B]/15 text-[#9A6700] dark:border-[#B8892D]/50 dark:bg-[#C99738]/15 dark:text-[#F4C452]';
    case 'rose':
      return 'border-red-200 bg-red-50 text-red-800 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-300';
    case 'sky':
      return 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/40 dark:text-sky-300';
    default:
      return 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300';
  }
}

export const StockActionSummaryCard: React.FC<{ data: StockActionSummaryData }> = ({ data }) => {
  const { t } = useTranslation();
  const approvalsCopy = t.stockApprovals;
  const entryCopy = t.employeeWarehouse;

  const movementLabel =
    data.transactionType === 'INWARD' ? approvalsCopy.inward : approvalsCopy.outward;

  const noteBannerClasses =
    data.noteOrReasonTone === 'rose'
      ? 'border-red-200 bg-red-50/80 text-red-800 dark:border-red-800/60 dark:bg-red-950/35 dark:text-red-200'
      : data.noteOrReasonTone === 'amber'
        ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-200'
        : 'border-[#E5E9EF] bg-white text-[#475569] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#D1D5DB]';

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-[#F7F8F7] p-3.5 text-left text-xs dark:border-[#2A2F38] dark:bg-[#13161B] space-y-2.5">
      {/* Badges + Document number */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${actionBadgeClasses(
              data.actionBadgeTone
            )}`}
          >
            {data.actionLabel}
          </span>
          <span className="inline-flex items-center rounded-md bg-[#15548A]/10 px-2 py-0.5 text-[10px] font-bold text-[#15548A] dark:bg-[#232832] dark:text-[#E5E7EB]">
            {movementLabel}
          </span>
        </div>
        {data.documentNumber && (
          <span className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#202B36] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#ECEEF2]">
            {data.documentNumber}
          </span>
        )}
      </div>

      {/* Warehouse, Date, Actor, Reference */}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-semibold text-[#475569] dark:text-[#D1D5DB]">
        <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
          {data.warehouseName}
        </span>
        <span aria-hidden="true">·</span>
        <span>{data.transactionDate}</span>
        {data.actorName && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {approvalsCopy.employee}: <strong className="text-[#202B36] dark:text-[#ECEEF2]">{data.actorName}</strong>
            </span>
          </>
        )}
        {data.referenceNumber && (
          <>
            <span aria-hidden="true">·</span>
            <span>#{data.referenceNumber}</span>
          </>
        )}
      </div>

      {(data.partyText || data.vehicleNumber) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
          {data.partyText && <span>{data.partyText}</span>}
          {data.vehicleNumber && (
            <span>
              {approvalsCopy.vehicleNumber}: {data.vehicleNumber}
            </span>
          )}
        </div>
      )}

      {/* Commodity Lines */}
      {data.lines.length > 0 && (
        <ul className="divide-y divide-[#E5E9EF] rounded-lg border border-[#E5E9EF] bg-white px-3 py-1.5 dark:divide-[#2A2F38] dark:border-[#2A2F38] dark:bg-[#181B20]">
          {data.lines.map((line) => {
            const qtyNum = Number(line.enteredQuantity);
            const qtyText = Number.isFinite(qtyNum) ? String(qtyNum) : String(line.enteredQuantity);
            const qtyBase = `${qtyText} ${line.enteredUnit}`;
            const bagNum = line.bagWeightKg ? Number(line.bagWeightKg) : NaN;
            const bagSuffix =
              line.enteredUnit === 'BAG' && Number.isFinite(bagNum) && bagNum > 0
                ? ` (${bagNum} kg/bag)`
                : '';
            const weightLabel =
              line.effectiveWeightKg !== null
                ? formatStockTonnes(line.effectiveWeightKg)
                : null;
            const hasActual =
              line.actualWeight !== null &&
              line.actualWeight !== undefined &&
              String(line.actualWeight).trim() !== '';

            return (
              <li
                key={line.key}
                className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-1.5"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#202B36] dark:text-[#ECEEF2] truncate">
                    {line.commodityName}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                    {qtyBase}
                    {bagSuffix}
                    {hasActual && weightLabel
                      ? ` · ${entryCopy.actualWeightLabel}: ${weightLabel}`
                      : ''}
                  </p>
                </div>

                <div className="shrink-0 text-right tabular-nums">
                  {weightLabel && (
                    <p className="font-extrabold text-[#15548A] dark:text-[#ECEEF2]">
                      {weightLabel}
                    </p>
                  )}
                  {line.lineTotalPrice !== null ? (
                    <p className="text-[11px] font-semibold text-[#475569] dark:text-[#D1D5DB]">
                      ₹{line.lineTotalPrice.toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                  ) : line.pricePerUnit !== null &&
                    line.pricePerUnit !== undefined &&
                    line.priceUnit ? (
                    <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                      ₹{Number(line.pricePerUnit).toLocaleString('en-IN')} / {line.priceUnit}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Totals */}
      {(data.totalEffectiveKg !== null || data.totalPrice !== null) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E9EF] pt-2 text-xs font-bold dark:border-[#2A2F38]">
          {data.totalEffectiveKg !== null && (
            <span className="text-[#15548A] tabular-nums dark:text-[#ECEEF2]">
              {approvalsCopy.totalQuantity}: {formatStockTonnes(data.totalEffectiveKg)}
            </span>
          )}
          {data.totalPrice !== null && (
            <span className="text-[#202B36] tabular-nums dark:text-[#ECEEF2]">
              {approvalsCopy.totalPrice}: ₹
              {data.totalPrice.toLocaleString('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          )}
        </div>
      )}

      {/* Optional Rejection Reason / Owner Remark / Notes */}
      {data.noteOrReasonText && (
        <div className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${noteBannerClasses}`}>
          {data.noteOrReasonLabel ? (
            <>
              <strong className="font-bold">{data.noteOrReasonLabel}:</strong>{' '}
            </>
          ) : null}
          <span>{data.noteOrReasonText}</span>
        </div>
      )}
    </div>
  );
};
