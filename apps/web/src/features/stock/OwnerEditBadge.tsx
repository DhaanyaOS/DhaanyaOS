import React from 'react';
import { MessageSquareText, Pencil } from 'lucide-react';

interface EditedByOwnerTagProps {
  label: string;
  compact?: boolean;
}

export const EditedByOwnerTag: React.FC<EditedByOwnerTagProps> = ({ label, compact = false }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border border-[#D4A039]/50 bg-[#FEF6E2] font-bold text-[#9A6700] dark:border-[#D4A039]/45 dark:bg-[#2B2314] dark:text-[#F4C452] ${
      compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
    }`}
  >
    <Pencil className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" />
    <span>{label}</span>
  </span>
);

interface OwnerFieldDiffProps {
  editedLabel: string;
  originalLabel: string;
  modifiedLabel: string;
  before: string | null;
  after: string | null;
  notProvidedLabel: string;
}

/**
 * Renders the inline "Edited by Owner" tag alongside the original employee value
 * and modified owner value directly beneath the changed field.
 */
export const OwnerFieldDiff: React.FC<OwnerFieldDiffProps> = ({
  editedLabel,
  originalLabel,
  modifiedLabel,
  before,
  after,
  notProvidedLabel,
}) => (
  <div className="mt-1.5 space-y-1 rounded-lg border border-[#D4A039]/35 bg-[#FEF9EC]/75 px-2.5 py-1.5 text-[11px] dark:border-[#D4A039]/30 dark:bg-[#231D12]">
    <div className="flex flex-wrap items-center gap-1.5">
      <EditedByOwnerTag label={editedLabel} compact />
    </div>
    <div className="grid grid-cols-1 gap-0.5 text-[11px]">
      <div className="text-[#64748B] dark:text-[#9CA3AF]">
        <span className="font-semibold">{originalLabel}:</span>{' '}
        <span className="line-through decoration-[#9A6700]/60 dark:decoration-[#F4C452]/60">
          {before || notProvidedLabel}
        </span>
      </div>
      <div className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
        <span className="text-[#9A6700] dark:text-[#F4C452]">{modifiedLabel}:</span>{' '}
        <span>{after || notProvidedLabel}</span>
      </div>
    </div>
  </div>
);

interface OwnerRemarkBoxProps {
  title: string;
  remark: string;
  editedAt?: string | null;
  editedByName?: string | null;
}

export const OwnerRemarkBox: React.FC<OwnerRemarkBoxProps> = ({
  title,
  remark,
  editedAt,
  editedByName,
}) => (
  <div className="rounded-xl border border-[#CBD5E1] bg-[#F7F9FC] p-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]">
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#15548A] dark:text-[#93C5FD]">
      <span className="inline-flex items-center gap-1.5">
        <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{title}</span>
      </span>
      {(editedByName || editedAt) && (
        <span className="font-medium text-[#64748B] dark:text-[#9CA3AF]">
          {editedByName ? editedByName : ''}
          {editedByName && editedAt ? ' · ' : ''}
          {editedAt ? new Date(editedAt).toLocaleString() : ''}
        </span>
      )}
    </div>
    <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[#334155] dark:text-[#D1D5DB]">
      {remark}
    </p>
  </div>
);
