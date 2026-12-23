import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingCombobox } from '../../components/FloatingCombobox';
import { FloatingDatePicker } from '../../components/FloatingDatePicker';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SuccessDialog } from '../../components/SuccessDialog';
import { SubmissionListRowsSkeleton } from '../../components/ShimmerSkeletons';
import { useAutoLoadMore } from '../../hooks/useAutoLoadMore';
import { WithdrawSubmissionSummary } from './WithdrawSubmissionSummary';
import {
  editStockTransactionSubmission,
  getMyStockSubmissions,
  getStockSubmission,
  StockActualWeightUnit,
  StockSubmissionItemInput,
  StockTransactionSubmission,
  StockTransactionSubmissionItem,
  StockPriceUnit,
  submitStockTransactionSubmission,
  withdrawStockTransactionSubmission,
} from '../../lib/api';
import { WarehouseCommodity } from '../../lib/api';
import {
  calculateStockEntryLineTotalPrice,
  calculateStockEntryTotalPrice,
} from '../stock/stock-entry-totals';
import {
  computeActualWeightKg,
  computeEstimatedWeightKg,
  isValidPositiveDecimal,
} from '../stock/stock-weights';

interface EmployeeStockEntryProps {
  businessId: string;
  warehouseId: string;
  warehouseName?: string;
  warehouseSelector?: React.ReactNode;
  assignedCommodities: WarehouseCommodity[];
  initialEditSubmissionId?: string | null;
  onEditStarted?: () => void;
  onSubmissionMutated?: () => void;
}

type TransactionType = 'INWARD' | 'OUTWARD';
type QuantityUnit = StockTransactionSubmissionItem['entered_unit'];
type SubmissionLine = {
  key: string;
  commodityId: string;
  quantity: string;
  unit: QuantityUnit;
  bagWeightKg: string;
  actualWeight: string;
  actualWeightUnit: StockActualWeightUnit | '';
  pricePerUnit: string;
  priceUnit: StockPriceUnit | '';
  sourceUnregisteredSubmissionId: string | null;
};
type EditingSubmission = { id: string; updatedAt: string };
type Operation = 'submit' | 'edit' | 'withdraw' | null;

const PAGE_SIZE = 25;
const MAX_SUBMISSION_LINES = 200;
const UNIT_FACTORS_MILLI_KG: Record<Exclude<QuantityUnit, 'BAG'>, number> = {
  KG: 1000,
  QUINTAL: 100000,
  METRIC_TONNE: 1000000,
};

function localDateInputValue(): string {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function decimalToMilli(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,3}))?$/.exec(value.trim());
  if (!match) return null;
  const fraction = (match[2] || '').padEnd(3, '0');
  const result = Number(match[1]) * 1000 + Number(fraction || '0');
  return Number.isSafeInteger(result) ? result : null;
}

function normalizeLineToMilliKg(line: SubmissionLine): number | null {
  const quantityMilli = decimalToMilli(line.quantity);
  if (quantityMilli === null || quantityMilli <= 0 || quantityMilli > 1_000_000_000) return null;

  const factorMilli = line.unit === 'BAG'
    ? decimalToMilli(line.bagWeightKg)
    : UNIT_FACTORS_MILLI_KG[line.unit];
  if (factorMilli === null || factorMilli === undefined || factorMilli <= 0 || factorMilli > 10_000_000) {
    return null;
  }

  return Math.round((quantityMilli * factorMilli) / 1000);
}

function formatMilliTonnes(value: number): string {
  return (value / 1_000_000).toFixed(3);
}

const typedNumberInputProps = {
  onWheel: (event: React.WheelEvent<HTMLInputElement>) => {
    event.currentTarget.blur();
  },
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
    }
  },
};

function createLine(commodityId = ''): SubmissionLine {
  return {
    key: crypto.randomUUID(),
    commodityId,
    quantity: '',
    unit: 'BAG',
    bagWeightKg: '',
    actualWeight: '',
    actualWeightUnit: '',
    pricePerUnit: '',
    priceUnit: '',
    sourceUnregisteredSubmissionId: null,
  };
}

function mapLineToInput(line: SubmissionLine): StockSubmissionItemInput {
  const actualWeight = line.actualWeight.trim();
  return {
    commodityId: line.commodityId,
    enteredQuantity: line.quantity.trim(),
    enteredUnit: line.unit,
    bagWeightKg: line.unit === 'BAG' ? line.bagWeightKg.trim() : null,
    actualWeight: actualWeight || null,
    actualWeightUnit: actualWeight ? line.actualWeightUnit || null : null,
    pricePerUnit: line.pricePerUnit.trim() || null,
    priceUnit: line.pricePerUnit.trim() ? line.priceUnit || null : null,
    sourceUnregisteredSubmissionId: line.sourceUnregisteredSubmissionId,
  };
}

function mapLinesToInput(lines: SubmissionLine[]): StockSubmissionItemInput[] {
  return lines.map(mapLineToInput);
}

function statusClasses(status: StockTransactionSubmission['status']): string {
  switch (status) {
    case 'PENDING_APPROVAL':
      return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800';
    case 'APPROVED':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800';
    case 'REJECTED':
      return 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800';
    case 'WITHDRAWN':
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700';
  }
}

export const EmployeeStockEntry: React.FC<EmployeeStockEntryProps> = ({
  businessId,
  warehouseId,
  warehouseName,
  warehouseSelector,
  assignedCommodities,
  initialEditSubmissionId,
  onEditStarted,
  onSubmissionMutated,
}) => {
  const { t } = useTranslation();
  const copy = t.employeeWarehouse;
  const activeCommodities = useMemo(
    () => assignedCommodities.filter((commodity) => commodity.isActive),
    [assignedCommodities]
  );
  const commodityNameMap = useMemo(
    () => new Map(assignedCommodities.map((commodity) => [commodity.commodityId, commodity.name])),
    [assignedCommodities]
  );

  const [transactionType, setTransactionType] = useState<TransactionType>('INWARD');
  const [transactionDate, setTransactionDate] = useState(localDateInputValue);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderCity, setSenderCity] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverCity, setReceiverCity] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<SubmissionLine[]>(() => [createLine()]);
  const [editing, setEditing] = useState<EditingSubmission | null>(null);
  const [operation, setOperation] = useState<Operation>(null);
  const [pendingWithdraw, setPendingWithdraw] = useState<StockTransactionSubmission | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [pendingIdempotency, setPendingIdempotency] = useState<{ payload: string; key: string } | null>(null);
  const [submissions, setSubmissions] = useState<StockTransactionSubmission[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    if (activeCommodities.length === 0) return;
    setLines((current) => current.map((line) =>
      line.commodityId ? line : { ...line, commodityId: activeCommodities[0].commodityId }
    ));
  }, [activeCommodities]);

  const loadHistory = useCallback(async (offset: number, append: boolean) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const page = await getMyStockSubmissions({
        status: 'ALL',
        warehouseId,
        limit: PAGE_SIZE,
        offset,
      });
      setSubmissions((current) => append ? [...current, ...page.submissions] : page.submissions);
      setHistoryTotal(page.pagination.total);
      setHistoryOffset(offset + page.submissions.length);
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : copy.historyLoadError);
    } finally {
      setHistoryLoading(false);
    }
  }, [copy.historyLoadError, warehouseId]);

  useEffect(() => {
    void loadHistory(0, false);
  }, [loadHistory]);

  const historySentinelRef = useAutoLoadMore({
    enabled: historyOffset < historyTotal,
    isLoading: historyLoading,
    onLoadMore: () => void loadHistory(historyOffset, true),
    rootMargin: '180px',
  });

  const totalEstimatedMilliKg = lines.reduce((total, line) => total + (normalizeLineToMilliKg(line) || 0), 0);
  const actualLinesValid = lines.every((line) => {
    const rawActual = line.actualWeight.trim();
    if (!rawActual) return true;
    return isValidPositiveDecimal(rawActual, 3, 1_000_000) && Boolean(line.actualWeightUnit);
  });
  const totalEffectiveKg = lines.every((line) => normalizeLineToMilliKg(line) && normalizeLineToMilliKg(line)! > 0) && actualLinesValid
    ? lines.reduce((total, line) => {
      const estKg = computeEstimatedWeightKg(line.quantity, line.unit, line.unit === 'BAG' ? line.bagWeightKg : null) || 0;
      const actKg = line.actualWeight.trim() ? computeActualWeightKg(line.actualWeight, line.actualWeightUnit) : null;
      return total + (actKg ?? estKg);
    }, 0)
    : null;
  const totalPrice = calculateStockEntryTotalPrice(mapLinesToInput(lines));
  const quantitiesAreValid = lines.every((line) => {
    const normalized = normalizeLineToMilliKg(line);
    return normalized !== null && normalized > 0;
  });
  const linesAreValid = lines.length > 0 && lines.every((line) => {
    const quantity = decimalToMilli(line.quantity);
    if (!line.commodityId || !activeCommodities.some((commodity) => commodity.commodityId === line.commodityId)) return false;
    if (quantity === null || quantity <= 0 || quantity > 1_000_000_000) return false;
    if (line.unit === 'BAG') {
      const bagWeight = decimalToMilli(line.bagWeightKg);
      if (bagWeight === null || bagWeight <= 0 || bagWeight > 10_000_000) return false;
    }
    if (line.actualWeight.trim()) {
      if (!isValidPositiveDecimal(line.actualWeight, 3, 1_000_000) || !line.actualWeightUnit) return false;
    }
    if (line.pricePerUnit.trim()) {
      if (!/^[0-9]+(?:\.[0-9]{1,4})?$/.test(line.pricePerUnit.trim())
        || Number(line.pricePerUnit) <= 0
        || !line.priceUnit) return false;
    }
    const normalized = normalizeLineToMilliKg(line);
    return normalized !== null && normalized > 0;
  });
  const canSubmit = Boolean(
    transactionDate && linesAreValid && activeCommodities.length > 0 && !operation
  );

  const resetForm = () => {
    setEditing(null);
    setTransactionType('INWARD');
    setTransactionDate(localDateInputValue());
    setReferenceNumber('');
    setVehicleNumber('');
    setSenderName('');
    setSenderCity('');
    setReceiverName('');
    setReceiverCity('');
    setNotes('');
    setLines([createLine(activeCommodities[0]?.commodityId || '')]);
    setPendingIdempotency(null);
  };

  const updateLine = (key: string, patch: Partial<SubmissionLine>) => {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  };

  const startEditing = useCallback(async (submissionId: string) => {
    setOperation('edit');
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const detail = await getStockSubmission(submissionId);
      setTransactionType(detail.submission.transaction_type);
      setTransactionDate(detail.submission.transaction_date);
      setReferenceNumber(detail.submission.reference_number || '');
      setVehicleNumber(detail.submission.vehicle_number || '');
      setSenderName(detail.submission.sender_name || '');
      setSenderCity(detail.submission.sender_city || '');
      setReceiverName(detail.submission.receiver_name || '');
      setReceiverCity(detail.submission.receiver_city || '');
      setNotes(detail.submission.notes || '');
      setLines(detail.items.map((item) => ({
        key: crypto.randomUUID(),
        commodityId: item.commodity_id,
        quantity: String(item.entered_quantity),
        unit: item.entered_unit,
        bagWeightKg: item.bag_weight_kg === null ? '' : String(item.bag_weight_kg),
        actualWeight: item.actual_weight === null || item.actual_weight === undefined ? '' : String(item.actual_weight),
        actualWeightUnit: item.actual_weight_unit || '',
        pricePerUnit: item.price_per_unit === null ? '' : String(item.price_per_unit),
        priceUnit: item.price_unit || '',
        sourceUnregisteredSubmissionId: item.source_unregistered_submission_id,
      })));
      setEditing({ id: detail.submission.id, updatedAt: detail.submission.updated_at });
      document.getElementById('employee-stock-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : copy.historyLoadError);
    } finally {
      setOperation(null);
    }
  }, [copy.historyLoadError]);

  useEffect(() => {
    if (!initialEditSubmissionId) return;
    onEditStarted?.();
    void startEditing(initialEditSubmissionId);
  }, [initialEditSubmissionId, onEditStarted, startEditing]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    setOperation(editing ? 'edit' : 'submit');
    setErrorMessage(null);
    setSuccessMessage(null);

    const payloadKey = JSON.stringify({
      businessId,
      warehouseId,
      transactionType,
      transactionDate,
      referenceNumber: referenceNumber.trim() || null,
      vehicleNumber: vehicleNumber.trim() || null,
      senderName: transactionType === 'INWARD' ? senderName.trim() || null : null,
      senderCity: transactionType === 'INWARD' ? senderCity.trim() || null : null,
      receiverName: transactionType === 'OUTWARD' ? receiverName.trim() || null : null,
      receiverCity: transactionType === 'OUTWARD' ? receiverCity.trim() || null : null,
      notes: notes.trim() || null,
      items: mapLinesToInput(lines),
    });
    const idempotencyKey = pendingIdempotency?.payload === payloadKey
      ? pendingIdempotency.key
      : `employee-submission:${crypto.randomUUID()}`;
    if (!editing) setPendingIdempotency({ payload: payloadKey, key: idempotencyKey });

    try {
      if (editing) {
        await editStockTransactionSubmission(editing.id, {
          expectedUpdatedAt: editing.updatedAt,
          transactionDate,
          referenceNumber: referenceNumber.trim() || null,
          vehicleNumber: vehicleNumber.trim() || null,
          senderName: transactionType === 'INWARD' ? senderName.trim() || null : null,
          senderCity: transactionType === 'INWARD' ? senderCity.trim() || null : null,
          receiverName: transactionType === 'OUTWARD' ? receiverName.trim() || null : null,
          receiverCity: transactionType === 'OUTWARD' ? receiverCity.trim() || null : null,
          notes: notes.trim() || null,
          items: mapLinesToInput(lines),
        });
        setSuccessMessage(copy.editSuccess);
      } else {
        await submitStockTransactionSubmission({
          businessId,
          warehouseId,
          transactionType,
          transactionDate,
          idempotencyKey,
          referenceNumber: referenceNumber.trim() || null,
          vehicleNumber: vehicleNumber.trim() || null,
          senderName: transactionType === 'INWARD' ? senderName.trim() || null : null,
          senderCity: transactionType === 'INWARD' ? senderCity.trim() || null : null,
          receiverName: transactionType === 'OUTWARD' ? receiverName.trim() || null : null,
          receiverCity: transactionType === 'OUTWARD' ? receiverCity.trim() || null : null,
          notes: notes.trim() || null,
          items: mapLinesToInput(lines),
        });
        setSuccessMessage(copy.submitSuccess);
      }
      resetForm();
      await loadHistory(0, false);
      onSubmissionMutated?.();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : copy.submitError);
    } finally {
      setOperation(null);
    }
  };

  const handleConfirmWithdraw = async () => {
    if (!pendingWithdraw) return;
    const targetSubmission = pendingWithdraw;
    setOperation('withdraw');
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await withdrawStockTransactionSubmission(targetSubmission.id);
      setSuccessMessage(copy.withdrawSuccess);
      await loadHistory(0, false);
      onSubmissionMutated?.();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : copy.submitError);
    } finally {
      setOperation(null);
      setPendingWithdraw(null);
    }
  };

  return (
    <div className="space-y-6">
      <section id="employee-stock-entry-form" className="scroll-mt-24 bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-7 shadow-xs space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <header className="space-y-1">
            <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.entryTitle}</h2>
            <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.entryDescription}</p>
          </header>
          {warehouseSelector && (
            <div className="w-full sm:w-80 shrink-0">
              {warehouseSelector}
            </div>
          )}
        </div>

        {errorMessage && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
            {errorMessage}
          </p>
        )}

        <SuccessDialog
          isOpen={Boolean(successMessage)}
          title={copy.entryTitle}
          message={successMessage}
          onClose={() => setSuccessMessage(null)}
        />

        {activeCommodities.length === 0 ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            {copy.noActiveCommodities}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <fieldset className="sm:col-span-2">
                <legend className="mb-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.transactionTypeLabel}</legend>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#D7DEE7] bg-[#F7F8F7] p-1 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  {(['INWARD', 'OUTWARD'] as const).map((type) => {
                    const selected = transactionType === type;
                    const Icon = type === 'INWARD' ? ArrowDownToLine : ArrowUpFromLine;
                    return (
                      <button
                        key={type}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setTransactionType(type)}
                        className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold transition-colors ${selected
                          ? 'bg-white text-[#15548A] shadow-xs dark:bg-[#20242C] dark:text-[#D1D5DB]'
                          : 'text-[#64748B] hover:text-[#202B36] dark:text-[#9CA3AF] dark:hover:text-white'
                          }`}
                      >
                        <Icon className="h-4 w-4" />
                        {type === 'INWARD' ? copy.inwardOption : copy.outwardOption}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                <span>{copy.transactionDateLabel}</span>
                <FloatingDatePicker
                  required
                  allowClear={false}
                  ariaLabel={copy.transactionDateLabel}
                  value={transactionDate}
                  onChange={setTransactionDate}
                  triggerClassName="h-10 rounded-md"
                />
              </div>

              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                {copy.referenceNumberLabel}
                <input
                  value={referenceNumber}
                  onChange={(event) => setReferenceNumber(event.target.value)}
                  placeholder={copy.referenceNumberPlaceholder}
                  className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] focus:ring-2 focus:ring-[#258DB1]/20 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                {copy.vehicleNumberLabel}
                <input
                  value={vehicleNumber}
                  onChange={(event) => setVehicleNumber(event.target.value)}
                  placeholder={copy.vehicleNumberPlaceholder}
                  className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] focus:ring-2 focus:ring-[#258DB1]/20 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                />
              </label>
              {transactionType === 'INWARD' ? (
                <>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                    {copy.supplierNameLabel}
                    <input
                      value={senderName}
                      onChange={(event) => setSenderName(event.target.value)}
                      className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                    {copy.supplierCityLabel}
                    <input
                      value={senderCity}
                      onChange={(event) => setSenderCity(event.target.value)}
                      className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                    {copy.customerNameLabel}
                    <input
                      value={receiverName}
                      onChange={(event) => setReceiverName(event.target.value)}
                      className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                    {copy.customerCityLabel}
                    <input
                      value={receiverCity}
                      onChange={(event) => setReceiverCity(event.target.value)}
                      className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                    />
                  </label>
                </>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {copy.lineItemsTitle} ({lines.length}/{MAX_SUBMISSION_LINES})
                </h3>
                <button
                  type="button"
                  disabled={lines.length >= MAX_SUBMISSION_LINES || Boolean(operation)}
                  onClick={() => setLines((current) => [...current, createLine(activeCommodities[0]?.commodityId)])}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                >
                  <Plus className="h-4 w-4" />{copy.addLineButton}
                </button>
              </div>

              <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
                {lines.map((line, index) => {
                  const normalized = normalizeLineToMilliKg(line);
                  const quantityMilli = decimalToMilli(line.quantity);
                  const bagWeightMilli = decimalToMilli(line.bagWeightKg);
                  const rawActual = line.actualWeight.trim();
                  const actualWeightValid = !rawActual || (isValidPositiveDecimal(rawActual, 3, 1_000_000) && Boolean(line.actualWeightUnit));
                  const actualWeightKg = rawActual && actualWeightValid
                    ? computeActualWeightKg(rawActual, line.actualWeightUnit)
                    : null;
                  const effectiveKg = normalized !== null && actualWeightValid
                    ? (actualWeightKg ?? normalized / 1000)
                    : null;
                  const lineTotalPrice = calculateStockEntryLineTotalPrice(mapLineToInput(line));
                  return (
                    <article key={line.key} className="space-y-3 rounded-xl border border-[#E5E9EF] p-3 dark:border-[#2A2F38] sm:p-4">
                      <header className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                          {copy.commodityLabel} {index + 1}
                        </h4>
                        <button
                          type="button"
                          disabled={lines.length === 1 || Boolean(operation)}
                          onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== line.key))}
                          aria-label={`${copy.removeLineButton} ${index + 1}`}
                          title={copy.removeLineButton}
                          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#64748B] hover:bg-red-50 hover:text-red-700 disabled:opacity-40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </header>
                      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                          <label htmlFor={`commodity-${line.key}`}>{copy.commodityLabel}</label>
                          <FloatingCombobox
                            id={`commodity-${line.key}`}
                            ariaLabel={copy.commodityLabel}
                            required
                            mutedPlaceholder
                            value={line.commodityId}
                            placeholder={copy.selectCommodity}
                            onSelectOption={(nextValue) => updateLine(line.key, {
                              commodityId: nextValue,
                              sourceUnregisteredSubmissionId: nextValue === line.commodityId
                                ? line.sourceUnregisteredSubmissionId
                                : null,
                            })}
                            options={activeCommodities.map((commodity) => ({
                              value: commodity.commodityId,
                              label: commodity.name,
                            }))}
                            triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
                          />
                        </div>
                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {copy.quantityLabel}
                          <input
                            required
                            type="number"
                            min="0.001"
                            max="1000000"
                            step="0.001"
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                            {...typedNumberInputProps}
                            className="no-number-spinner h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] focus:ring-2 focus:ring-[#258DB1]/20 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                          />
                        </label>
                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <label htmlFor={`unit-${line.key}`}>{copy.unitLabel}</label>
                          <FloatingSelect
                            id={`unit-${line.key}`}
                            ariaLabel={copy.unitLabel}
                            value={line.unit}
                            onChange={(nextValue) => {
                              const nextUnit = nextValue as QuantityUnit;
                              updateLine(line.key, {
                                unit: nextUnit,
                                ...(nextUnit === 'BAG' ? {} : { bagWeightKg: '' }),
                              });
                            }}
                            options={[
                              { value: 'BAG', label: 'BAG' },
                              { value: 'METRIC_TONNE', label: 'TONNE' },
                              { value: 'QUINTAL', label: 'QUINTAL' },
                              { value: 'KG', label: 'KG' },
                            ]}
                            triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
                          />
                        </div>
                        {line.unit === 'BAG' ? (
                          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                            {copy.bagWeightLabel}
                            <input
                              required
                              type="number"
                              min="0.001"
                              max="10000"
                              step="0.001"
                              inputMode="decimal"
                              value={line.bagWeightKg}
                              onChange={(event) => updateLine(line.key, { bagWeightKg: event.target.value })}
                              {...typedNumberInputProps}
                              className="no-number-spinner h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] focus:ring-2 focus:ring-[#258DB1]/20 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                            />
                          </label>
                        ) : (
                          <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                            <span>{copy.bagWeightLabel}</span>
                            <span className="flex h-10 items-center text-xs font-normal text-[#64748B] dark:text-[#9CA3AF]">{copy.notApplicable}</span>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-12">
                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                          {copy.actualWeightLabel}
                          <input
                            type="number"
                            min="0.001"
                            max="1000000"
                            step="0.001"
                            inputMode="decimal"
                            value={line.actualWeight}
                            onChange={(event) => updateLine(line.key, { actualWeight: event.target.value })}
                            {...typedNumberInputProps}
                            className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                          />
                        </label>
                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                          <label htmlFor={`actual-weight-unit-${line.key}`}>{copy.actualWeightUnitLabel}</label>
                          <FloatingSelect
                            id={`actual-weight-unit-${line.key}`}
                            ariaLabel={copy.actualWeightUnitLabel}
                            value={line.actualWeightUnit}
                            placeholder={copy.selectActualWeightUnit}
                            onChange={(nextValue) => updateLine(line.key, { actualWeightUnit: nextValue as StockActualWeightUnit | '' })}
                            options={[
                              { value: 'METRIC_TONNE', label: 'Tonne' },
                              { value: 'QUINTAL', label: 'Quintal' },
                              { value: 'KG', label: 'KG' },
                            ]}
                            triggerClassName="h-10 min-w-0 rounded-md dark:bg-[#13161B]"
                          />
                        </div>
                        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                          {copy.pricePerUnitLabel}
                          <input
                            type="number"
                            min="0.0001"
                            step="0.0001"
                            inputMode="decimal"
                            value={line.pricePerUnit}
                            onChange={(event) => updateLine(line.key, { pricePerUnit: event.target.value })}
                            {...typedNumberInputProps}
                            className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                          />
                        </label>
                        <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                          <label htmlFor={`price-unit-${line.key}`}>{copy.priceUnitLabel}</label>
                          <FloatingSelect
                            id={`price-unit-${line.key}`}
                            ariaLabel={copy.priceUnitLabel}
                            value={line.priceUnit}
                            placeholder={copy.selectPriceUnit}
                            onChange={(nextValue) => updateLine(line.key, { priceUnit: nextValue as StockPriceUnit | '' })}
                            options={[
                              { value: 'KG', label: 'KG' },
                              { value: 'QUINTAL', label: 'QUINTAL' },
                              { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
                              { value: 'BAG', label: 'BAG' },
                            ]}
                            triggerClassName="h-10 min-w-0 rounded-md dark:bg-[#13161B]"
                          />
                        </div>
                        <div className="flex min-h-10 flex-col justify-center rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-1">
                          <span className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.lineEstimatedWeight}</span>
                          <span className="text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                            {normalized === null ? '—' : `${formatMilliTonnes(normalized)} T`}
                          </span>
                        </div>
                        <div className="flex min-h-10 flex-col justify-center rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-1">
                          <span className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.lineEffectiveWeight}</span>
                          <span className="text-sm font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                            {effectiveKg === null ? '—' : `${(effectiveKg / 1000).toFixed(3)} T`}
                          </span>
                        </div>
                        <div className="flex min-h-10 flex-col justify-center rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-2">
                          <span className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.lineTotalPrice}</span>
                          <span className="text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                            {lineTotalPrice === null
                              ? '—'
                              : `₹${lineTotalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </span>
                        </div>
                      </div>
                      {rawActual && !actualWeightValid ? (
                        <p className="text-xs text-red-700 dark:text-red-300">{copy.actualWeightError}</p>
                      ) : null}
                      {normalized !== null && !rawActual ? (
                        <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">{copy.estimatedWeightUsedHint}</p>
                      ) : null}
                      {line.quantity && (quantityMilli === null || quantityMilli <= 0 || quantityMilli > 1_000_000_000) ? (
                        <p className="text-xs text-red-700 dark:text-red-300">{copy.quantityError}</p>
                      ) : null}
                      {line.unit === 'BAG' && line.bagWeightKg && (bagWeightMilli === null || bagWeightMilli <= 0 || bagWeightMilli > 10_000_000) ? (
                        <p className="text-xs text-red-700 dark:text-red-300">{copy.bagWeightError}</p>
                      ) : null}
                      {normalized === 0 ? (
                        <p className="text-xs text-red-700 dark:text-red-300">{copy.normalizedQuantityError}</p>
                      ) : null}
                      {line.pricePerUnit.trim() && (!/^[0-9]+(?:\.[0-9]{1,4})?$/.test(line.pricePerUnit.trim()) || Number(line.pricePerUnit) <= 0 || !line.priceUnit) ? (
                        <p className="text-xs text-red-700 dark:text-red-300">{copy.priceError}</p>
                      ) : null}
                    </article>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#2A2F38] sm:grid-cols-2 lg:grid-cols-5">
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] sm:col-span-2 lg:col-span-2">
                  {copy.notesLabel}
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder={copy.notesPlaceholder}
                    className="min-h-16 resize-y rounded-md border border-[#D7DEE7] bg-white px-3 py-2 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] focus:ring-2 focus:ring-[#258DB1]/20 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                  />
                </label>
                <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.totalEstimatedWeight}</p>
                  <p className="text-base font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                    {quantitiesAreValid ? `${formatMilliTonnes(totalEstimatedMilliKg)} T` : '—'}
                  </p>
                </div>
                <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.totalEffectiveWeight}</p>
                  <p className="text-base font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                    {totalEffectiveKg === null ? '—' : `${(totalEffectiveKg / 1000).toFixed(3)} T`}
                  </p>
                </div>
                <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.totalPrice}</p>
                  <p className="text-base font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                    {totalPrice === null ? '—' : `₹${totalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {editing && (
                  <button
                    type="button"
                    disabled={Boolean(operation)}
                    onClick={() => { resetForm(); setErrorMessage(null); }}
                    className="min-h-10 rounded-md border border-[#D7DEE7] px-4 text-sm font-semibold text-[#475569] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                  >
                    {copy.cancelEditButton}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!canSubmit}
                  className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#15548A] px-4 text-sm font-semibold text-white hover:bg-[#10426e] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
                >
                  {operation === 'submit' || operation === 'edit'
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : <Check className="h-4 w-4" />}
                  {editing ? copy.saveEditButton : copy.submitButton}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      <section className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-7 shadow-xs space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.historyTitle}</h2>
            <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.historyDescription}</p>
          </div>
          <button
            type="button"
            disabled={historyLoading}
            onClick={() => void loadHistory(0, false)}
            aria-label={copy.refreshHistory}
            title={copy.refreshHistory}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#D7DEE7] text-[#475569] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
          >
            {historyLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </header>

        {historyError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{historyError}</p>}
        {historyLoading && submissions.length === 0 ? (
          <SubmissionListRowsSkeleton count={3} />
        ) : submissions.length === 0 ? (
          <p className="py-4 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.historyEmpty}</p>
        ) : (
          <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
            {submissions.map((submission) => (
              <article key={submission.id} className="space-y-2 py-4 first:pt-1">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusClasses(submission.status)}`}>
                        {copy.statusLabels[submission.status]}
                      </span>
                      <span className="text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                        {submission.transaction_type === 'INWARD' ? copy.inwardOption : copy.outwardOption}
                      </span>
                      <span className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{submission.transaction_date}</span>
                    </div>
                    {submission.reference_number && (
                      <p className="text-sm font-semibold text-[#202B36] dark:text-[#ECEEF2]">{submission.reference_number}</p>
                    )}
                    {submission.status === 'REJECTED' && submission.rejection_reason && (
                      <p className="text-sm text-red-700 dark:text-red-300">
                        <span className="font-semibold">{copy.rejectionReasonLabel}: </span>{submission.rejection_reason}
                      </p>
                    )}
                  </div>
                  {submission.status === 'PENDING_APPROVAL' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={Boolean(operation)}
                        onClick={() => void startEditing(submission.id)}
                        className="min-h-9 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                      >
                        {copy.editButton}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(operation)}
                        onClick={() => setPendingWithdraw(submission)}
                        className="min-h-9 rounded-md border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
                      >
                        {operation === 'withdraw' && pendingWithdraw?.id === submission.id ? (
                          <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />
                        ) : null}
                        {copy.withdrawButton}
                      </button>
                    </div>
                  )}
                </div>
                {submission.notes && <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{submission.notes}</p>}
              </article>
            ))}
          </div>
        )}

        {historyOffset < historyTotal && (
          <div ref={historySentinelRef} className="pt-1">
            <button
              type="button"
              disabled={historyLoading}
              onClick={() => void loadHistory(historyOffset, true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#475569] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
            >
              {historyLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              {copy.loadMore}
            </button>
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingWithdraw)}
        title={copy.withdrawConfirm}
        detail={
          pendingWithdraw ? (
            <WithdrawSubmissionSummary
              submission={pendingWithdraw}
              commodityNames={commodityNameMap}
              warehouseName={warehouseName}
            />
          ) : undefined
        }
        confirmLabel={copy.withdrawButton}
        cancelLabel={t.warehouses.cancelButton}
        isConfirming={operation === 'withdraw'}
        onConfirm={() => void handleConfirmWithdraw()}
        onCancel={() => setPendingWithdraw(null)}
      />
    </div>
  );
};
