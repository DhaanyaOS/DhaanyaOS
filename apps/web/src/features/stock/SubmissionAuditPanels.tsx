import React from 'react';
import type { StockTransactionReview } from '../../lib/api';
import type { CommodityLineOwnerDiff } from './CommodityLinesDetailList';
import {
  extractSingleOwnerEditStepChanges,
  type LineDiffValue,
  type OwnerEditDiffSummary,
  type RemovedLineSummary,
} from './ownerEditDiff';

export function buildCommodityLineOwnerDiff(
  diffSummary: OwnerEditDiffSummary | null,
  index: number,
  resolveCommodityName: (id: string) => string
): CommodityLineOwnerDiff | null {
  const lineDiff: LineDiffValue | undefined = diffSummary?.lineDiffsByIndex[index];
  if (!lineDiff || !lineDiff.editedByOwner) return null;

  return {
    addedByOwner: lineDiff.addedByOwner,
    editedByOwner: lineDiff.editedByOwner,
    ...(lineDiff.commodityChanged && lineDiff.beforeCommodityId
      ? { beforeCommodityName: resolveCommodityName(lineDiff.beforeCommodityId) }
      : {}),
    ...(lineDiff.quantityChanged ? { beforeQuantity: lineDiff.beforeQuantity } : {}),
    ...(lineDiff.unitChanged ? { beforeUnit: lineDiff.beforeUnit } : {}),
    ...(lineDiff.actualWeightChanged ? { beforeActualWeight: lineDiff.beforeActualWeight } : {}),
    ...(lineDiff.priceChanged ? { beforePrice: lineDiff.beforePrice } : {}),
  };
}

interface SubmissionRemovedLinesNoticeProps {
  removedLines: RemovedLineSummary[];
  resolveCommodityName: (id: string) => string;
  removedLabel: string;
}

export const SubmissionRemovedLinesNotice: React.FC<SubmissionRemovedLinesNoticeProps> = ({
  removedLines,
  resolveCommodityName,
  removedLabel,
}) => {
  if (removedLines.length === 0) return null;
  return (
    <div className="mt-2.5 rounded-xl border border-[#D4A039]/40 bg-[#FEF9EC]/75 p-3 text-xs dark:border-[#D4A039]/30 dark:bg-[#231D12]">
      <p className="font-bold text-[#9A6700] dark:text-[#F4C452]">{removedLabel}</p>
      <ul className="mt-1 space-y-0.5 text-[#475569] dark:text-[#D1D5DB]">
        {removedLines.map((line, idx) => (
          <li key={`${line.commodityId}-${idx}`} className="line-through opacity-85">
            {resolveCommodityName(line.commodityId)} — {line.quantity} {line.unit}
          </li>
        ))}
      </ul>
    </div>
  );
};

export interface PriceOrWeightChangeDisplay {
  commodityId: string;
  before: string | null;
  after: string | null;
}

interface SubmissionReviewTimelineProps {
  reviews: StockTransactionReview[];
  eventLabels: Record<StockTransactionReview['event_type'], string>;
  resolveWarehouseName: (id: string) => string;
  resolveCommodityName: (id: string) => string;
  priceChangesLabel: string;
  actualWeightChangesLabel: string;
  remarkLabel: string;
  notProvidedLabel: string;
  fieldLabels: {
    warehouse: string;
    movementType: string;
    referenceNumber: string;
    vehicleNumber: string;
    supplierName: string;
    supplierCity: string;
    customerName: string;
    customerCity: string;
    notes: string;
    commodityLine: string;
  };
  getApprovedPriceChanges?: (review: StockTransactionReview) => PriceOrWeightChangeDisplay[];
  getApprovedActualWeightChanges?: (review: StockTransactionReview) => PriceOrWeightChangeDisplay[];
}

export const SubmissionReviewTimeline: React.FC<SubmissionReviewTimelineProps> = ({
  reviews,
  eventLabels,
  resolveWarehouseName,
  resolveCommodityName,
  priceChangesLabel,
  actualWeightChangesLabel,
  remarkLabel,
  notProvidedLabel,
  fieldLabels,
  getApprovedPriceChanges,
  getApprovedActualWeightChanges,
}) => (
  <ol className="space-y-2.5">
    {reviews.map((review) => {
      const ownerChanges = extractSingleOwnerEditStepChanges(
        review,
        resolveWarehouseName,
        resolveCommodityName,
        fieldLabels
      );
      const priceChanges = getApprovedPriceChanges ? getApprovedPriceChanges(review) : [];
      const weightChanges = getApprovedActualWeightChanges ? getApprovedActualWeightChanges(review) : [];
      const isOwnerEdit = review.event_type === 'OWNER_EDITED';

      return (
        <li
          key={review.id}
          className={`space-y-1 border-l-2 pl-3 text-xs ${
            isOwnerEdit
              ? 'border-[#D4A039]/80'
              : 'border-[#258DB1]/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`font-semibold ${
                isOwnerEdit
                  ? 'text-[#9A6700] dark:text-[#F4C452]'
                  : 'text-[#334155] dark:text-[#D1D5DB]'
              }`}
            >
              {eventLabels[review.event_type]}
            </span>
            <time className="text-[#64748B] dark:text-[#9CA3AF]">
              {new Date(review.created_at).toLocaleString()}
            </time>
          </div>

          {review.reason && (
            <p className="text-[#334155] dark:text-[#D1D5DB]">
              <span className="font-semibold">{remarkLabel}: </span>
              {review.reason}
            </p>
          )}

          {ownerChanges.map((change, idx) => (
            <p key={`${review.id}-diff-${idx}`} className="text-[#475569] dark:text-[#D1D5DB]">
              <span className="font-semibold">{change.label}:</span>{' '}
              <span className="line-through opacity-75">{change.before || notProvidedLabel}</span> →{' '}
              <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                {change.after || notProvidedLabel}
              </span>
            </p>
          ))}

          {priceChanges.map((change) => (
            <p key={`${review.id}-price-${change.commodityId}`} className="text-[#475569] dark:text-[#D1D5DB]">
              {priceChangesLabel}: {resolveCommodityName(change.commodityId)} —{' '}
              {change.before || notProvidedLabel} → {change.after || notProvidedLabel}
            </p>
          ))}

          {weightChanges.map((change) => (
            <p key={`${review.id}-wt-${change.commodityId}`} className="text-[#475569] dark:text-[#D1D5DB]">
              {actualWeightChangesLabel}: {resolveCommodityName(change.commodityId)} —{' '}
              {change.before || notProvidedLabel} → {change.after || notProvidedLabel}
            </p>
          ))}
        </li>
      );
    })}
  </ol>
);
