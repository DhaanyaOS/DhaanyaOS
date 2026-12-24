import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { ROUTES } from '../../lib/routes';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingCombobox } from '../../components/FloatingCombobox';
import { FloatingDatePicker } from '../../components/FloatingDatePicker';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  buildStockSummaryFromFormLines,
  StockActionSummaryCard,
  StockActionSummaryData,
} from '../stock/StockActionSummaryCard';
import {
  editStockTransactionSubmission,
  getStockSubmission,
  StockActualWeightUnit,
  StockSubmissionItemInput,
  StockTransactionSubmissionItem,
  StockPriceUnit,
  submitStockTransactionSubmission,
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
type Operation = 'submit' | 'edit' | null;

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
  const navigate = useNavigate();
  const activeCommodities = useMemo(
    () => assignedCommodities.filter((commodity) => commodity.isActive),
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successFeedback, setSuccessFeedback] = useState<{
    title: string;
    message: string;
    submissionId: string;
    summary: StockActionSummaryData;
  } | null>(null);
  const [pendingIdempotency, setPendingIdempotency] = useState<{ payload: string; key: string } | null>(null);

  useEffect(() => {
    if (activeCommodities.length === 0) return;
    setLines((current) => current.map((line) =>
      line.commodityId ? line : { ...line, commodityId: activeCommodities[0].commodityId }
    ));
  }, [activeCommodities]);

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
    setSuccessFeedback(null);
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
    setSuccessFeedback(null);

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
      const commodityNamesMap = new Map(
        assignedCommodities.map((commodity) => [commodity.commodityId, commodity.name])
      );
      const summary = buildStockSummaryFromFormLines({
        actionLabel: editing
          ? t.stockApprovals.reviewEventLabels.EDITED
          : t.stockApprovals.reviewEventLabels.SUBMITTED,
        actionBadgeTone: editing ? 'sky' : 'emerald',
        transactionType,
        transactionDate,
        warehouseName: warehouseName || warehouseId.slice(0, 8),
        referenceNumber,
        senderName,
        senderCity,
        receiverName,
        receiverCity,
        vehicleNumber,
        noteOrReasonLabel: t.stockApprovals.notes,
        noteOrReasonText: notes,
        lines,
        commodityNames: commodityNamesMap,
        partyLabels: {
          supplierLabel: t.stockApprovals.supplierName,
          customerLabel: t.stockApprovals.customerName,
        },
      });
      if (editing) {
        const result = await editStockTransactionSubmission(editing.id, {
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
        setSuccessFeedback({
          title: t.stockApprovals.actionAlertTitles.EDITED,
          message: copy.editSuccess,
          submissionId: result?.submission?.id || editing.id,
          summary,
        });
      } else {
        const result = await submitStockTransactionSubmission({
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
        setSuccessFeedback({
          title: t.stockApprovals.actionAlertTitles.SUBMITTED,
          message: copy.submitSuccess,
          submissionId: result?.submission?.id || '',
          summary,
        });
      }
      resetForm();
      onSubmissionMutated?.();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : copy.submitError);
    } finally {
      setOperation(null);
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
          isOpen={Boolean(successFeedback)}
          title={successFeedback?.title || copy.entryTitle}
          message={successFeedback?.message ?? null}
          summary={
            successFeedback?.summary ? (
              <StockActionSummaryCard data={successFeedback.summary} />
            ) : null
          }
          secondaryActionLabel={successFeedback?.submissionId ? copy.viewSubmissionButton : undefined}
          onSecondaryAction={
            successFeedback?.submissionId
              ? () => {
                  const targetId = successFeedback.submissionId;
                  setSuccessFeedback(null);
                  navigate(`${ROUTES.EMPLOYEE.SUBMISSIONS}?submissionId=${encodeURIComponent(targetId)}`);
                }
              : undefined
          }
          onClose={() => setSuccessFeedback(null)}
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
    </div>
  );
};
