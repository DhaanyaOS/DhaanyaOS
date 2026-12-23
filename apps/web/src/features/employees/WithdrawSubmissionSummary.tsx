import React from 'react';
import {
  StockTransactionSubmission,
  StockTransactionSubmissionItem,
} from '../../lib/api';
import { useTranslation } from '../../i18n/LanguageContext';
import { computeSubmissionItemKg, formatStockTonnes } from './useEmployeeWorkspace';
import { resolveItemWeights } from '../stock/stock-weights';

interface WithdrawSubmissionSummaryProps {
  submission: StockTransactionSubmission;
  items?: StockTransactionSubmissionItem[];
  commodityNames: Map<string, string>;
  warehouseName?: string;
}

/**
 * Compact summary of important stock details (type, date, warehouse, commodities, quantities)
 * shown inside the Withdraw confirmation dialog.
 */
export const WithdrawSubmissionSummary: React.FC<WithdrawSubmissionSummaryProps> = ({
  submission,
  items,
  commodityNames,
  warehouseName,
}) => {
  const { t } = useTranslation();
  const copy = t.employeeWarehouse;
  const resolvedItems = items ?? submission.items ?? [];
  const totalKg = resolvedItems.reduce(
    (sum, item) => sum + computeSubmissionItemKg(item),
    0
  );

  const movementLabel =
    submission.transaction_type === 'INWARD' ? copy.inwardOption : copy.outwardOption;

  return (
    <div className="space-y-2.5 text-left font-normal">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
        <span className="rounded-md bg-[#15548A]/10 px-2 py-0.5 font-bold text-[#15548A] dark:bg-[#2A2F38] dark:text-[#E5E7EB]">
          {movementLabel}
        </span>
        <span>{submission.transaction_date}</span>
        {warehouseName && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
              {warehouseName}
            </span>
          </>
        )}
        {submission.reference_number && (
          <>
            <span aria-hidden="true">·</span>
            <span>#{submission.reference_number}</span>
          </>
        )}
      </div>

      {resolvedItems.length > 0 && (
        <ul className="divide-y divide-[#E5E9EF] border-t border-[#E5E9EF] pt-2 dark:divide-[#2A2F38] dark:border-[#2A2F38]">
          {resolvedItems.map((item) => {
            const name =
              commodityNames.get(item.commodity_id) || item.commodity_id.slice(0, 8);
            const weights = resolveItemWeights(item);
            const effectiveLabel = formatStockTonnes(weights.effectiveWeightKg);
            const qtyLabel =
              weights.actualWeight !== null && weights.actualWeightUnit
                ? `${Number(item.entered_quantity)} ${item.entered_unit} · ${copy.actualWeightLabel}: ${weights.actualWeight} ${weights.actualWeightUnit} (${effectiveLabel})`
                : item.entered_unit === 'KG'
                  ? effectiveLabel
                  : `${Number(item.entered_quantity)} ${item.entered_unit} (${effectiveLabel})`;

            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0 text-sm"
              >
                <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {name}
                </span>
                <span className="shrink-0 font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                  {qtyLabel}
                </span>
                {item.price_per_unit !== null && item.price_unit ? (
                  <span className="shrink-0 text-xs font-semibold tabular-nums text-[#475569] dark:text-[#D1D5DB]">
                    ₹{Number(item.price_per_unit).toFixed(4)} / {item.price_unit}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {resolvedItems.length > 1 && (
        <div className="flex items-center justify-between border-t border-[#E5E9EF] pt-2 text-xs font-bold dark:border-[#2A2F38]">
          <span className="text-[#64748B] dark:text-[#9CA3AF]">
            {t.employeePortal.totalSubmittedKgLabel}
          </span>
          <span className="tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
            {formatStockTonnes(totalKg)}
          </span>
        </div>
      )}
    </div>
  );
};
