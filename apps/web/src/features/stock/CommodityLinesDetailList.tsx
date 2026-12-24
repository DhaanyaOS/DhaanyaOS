import React from 'react';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';
import { EditedByOwnerTag } from './OwnerEditBadge';
import { computeStockLineTotalPrice } from './stock-entry-totals';

export interface CommodityLineOwnerDiff {
  addedByOwner?: boolean;
  editedByOwner?: boolean;
  beforeCommodityName?: string | null;
  beforeQuantity?: string | null;
  beforeUnit?: string | null;
  beforeActualWeight?: string | null;
  beforePrice?: string | null;
}

export interface CommodityLineDetailCardData {
  id: string;
  commodityName: string;
  enteredQuantity: number | string;
  enteredUnit: string;
  bagWeightKg?: number | null;
  estimatedWeightKg: number;
  actualWeight?: number | string | null;
  actualWeightUnit?: string | null;
  actualWeightKg?: number | null;
  effectiveWeightKg: number;
  isEstimatedFallback?: boolean;
  pricePerUnit?: number | string | null;
  priceUnit?: string | null;
  lineTotalPrice?: number | null;
  ownerDiff?: CommodityLineOwnerDiff | null;
}

export interface CommodityLineDetailLabels {
  quantity: string;
  unit: string;
  estimatedWeight: string;
  actualWeight: string;
  effectiveWeight: string;
  pricePerUnit: string;
  totalPrice: string;
  notProvided: string;
  estimatedFallbackBadge: string;
  editedByOwnerTag?: string;
  addedByOwnerTag?: string;
  originalLabel?: string;
  modifiedLabel?: string;
}

interface CommodityLineDetailCardProps {
  item: CommodityLineDetailCardData;
  labels: CommodityLineDetailLabels;
  actualWeightEditor?: React.ReactNode;
  priceEditor?: React.ReactNode;
}

function formatUnitDisplay(enteredUnit: string, bagWeightKg?: number | null): string {
  if (enteredUnit === 'BAG' && bagWeightKg !== null && bagWeightKg !== undefined) {
    return `${enteredUnit} (${bagWeightKg} kg)`;
  }
  return enteredUnit;
}

export const CommodityLineDetailCard: React.FC<CommodityLineDetailCardProps> = ({
  item,
  labels,
  actualWeightEditor,
  priceEditor,
}) => {
  const isFallback = item.isEstimatedFallback ?? item.actualWeightKg === null;
  const actualWeightKg = item.actualWeightKg ?? null;
  const hasPrice =
    item.pricePerUnit !== null &&
    item.pricePerUnit !== undefined &&
    Boolean(item.priceUnit);
  const resolvedTotalPrice =
    item.lineTotalPrice !== undefined
      ? item.lineTotalPrice
      : computeStockLineTotalPrice({
          enteredQuantity: item.enteredQuantity,
          enteredUnit: item.enteredUnit,
          effectiveWeightKg: item.effectiveWeightKg,
          pricePerUnit: item.pricePerUnit,
          priceUnit: item.priceUnit,
        });

  const ownerDiff = item.ownerDiff || null;
  const originalLabel = labels.originalLabel || 'Original';

  const renderInlineBefore = (beforeValue: string | null | undefined) => {
    if (beforeValue === undefined) return null;
    return (
      <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-[#9A6700] dark:text-[#F4C452]">
        <span className="font-semibold">{originalLabel}:</span>
        <span className="line-through opacity-85">{beforeValue || labels.notProvided}</span>
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7]/70 p-3.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E5E9EF] pb-2.5 dark:border-[#2A2F38]">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="break-words text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
              {item.commodityName}
            </span>
            {ownerDiff?.addedByOwner ? (
              <EditedByOwnerTag
                label={labels.addedByOwnerTag || labels.editedByOwnerTag || 'Edited by Owner'}
                compact
              />
            ) : ownerDiff?.editedByOwner ? (
              <EditedByOwnerTag
                label={labels.editedByOwnerTag || 'Edited by Owner'}
                compact
              />
            ) : null}
          </div>
          {ownerDiff?.beforeCommodityName && renderInlineBefore(ownerDiff.beforeCommodityName)}
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#9CA3AF]">
            {labels.effectiveWeight}
          </div>
          <div className="text-sm font-extrabold tabular-nums text-[#15548A] dark:text-[#ECEEF2]">
            {formatStockTonnes(item.effectiveWeightKg)}
          </div>
          {isFallback && (
            <div className="text-[10px] text-[#64748B] dark:text-[#9CA3AF]">
              {labels.estimatedFallbackBadge}
            </div>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 pt-2.5 text-xs sm:grid-cols-3">
        <div>
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.quantity}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
            {item.enteredQuantity}
            {ownerDiff?.beforeQuantity !== undefined && renderInlineBefore(ownerDiff.beforeQuantity)}
          </dd>
        </div>

        <div>
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.unit}</dt>
          <dd className="mt-0.5 break-words font-semibold text-[#202B36] dark:text-[#ECEEF2]">
            {formatUnitDisplay(item.enteredUnit, item.bagWeightKg)}
            {ownerDiff?.beforeUnit !== undefined && renderInlineBefore(ownerDiff.beforeUnit)}
          </dd>
        </div>

        <div className="col-span-2 sm:col-span-1">
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.estimatedWeight}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
            {formatStockTonnes(item.estimatedWeightKg)}
          </dd>
        </div>
      </dl>

      <dl
        className={`mt-2.5 grid gap-x-3 gap-y-2.5 border-t border-[#E5E9EF]/80 pt-2.5 text-xs dark:border-[#2A2F38] ${
          actualWeightEditor || priceEditor
            ? 'grid-cols-1'
            : 'grid-cols-2 sm:grid-cols-3'
        }`}
      >
        <div>
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.actualWeight}</dt>
          <dd className="mt-1">
            {actualWeightEditor ??
              (actualWeightKg !== null ? (
                <span className="font-semibold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                  {formatStockTonnes(actualWeightKg)}
                </span>
              ) : (
                <span className="font-medium text-[#64748B] dark:text-[#9CA3AF]">
                  {labels.notProvided}
                </span>
              ))}
            {ownerDiff?.beforeActualWeight !== undefined &&
              renderInlineBefore(ownerDiff.beforeActualWeight)}
          </dd>
        </div>

        <div>
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.pricePerUnit}</dt>
          <dd className="mt-1">
            {priceEditor ??
              (hasPrice ? (
                <span className="break-words font-semibold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                  ₹{Number(item.pricePerUnit).toFixed(4)} / {item.priceUnit}
                </span>
              ) : (
                <span className="font-medium text-[#64748B] dark:text-[#9CA3AF]">
                  {labels.notProvided}
                </span>
              ))}
            {ownerDiff?.beforePrice !== undefined && renderInlineBefore(ownerDiff.beforePrice)}
          </dd>
        </div>

        <div className={actualWeightEditor || priceEditor ? '' : 'col-span-2 sm:col-span-1'}>
          <dt className="text-[#64748B] dark:text-[#9CA3AF]">{labels.totalPrice}</dt>
          <dd className="mt-1">
            {resolvedTotalPrice !== null ? (
              <span className="font-semibold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                ₹
                {resolvedTotalPrice.toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
            ) : (
              <span className="font-medium text-[#64748B] dark:text-[#9CA3AF]">
                {labels.notProvided}
              </span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
};

interface CommodityLinesDetailListProps {
  items: CommodityLineDetailCardData[];
  labels: CommodityLineDetailLabels;
}

export const CommodityLinesDetailList: React.FC<CommodityLinesDetailListProps> = ({
  items,
  labels,
}) => {
  return (
    <div className="space-y-2.5">
      {items.map((item) => (
        <CommodityLineDetailCard key={item.id} item={item} labels={labels} />
      ))}
    </div>
  );
};
