import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingCombobox } from '../../components/FloatingCombobox';
import { FloatingDatePicker } from '../../components/FloatingDatePicker';
import { ChipRowSkeleton } from '../../components/ShimmerSkeletons';
import { SuccessDialog } from '../../components/SuccessDialog';
import {
  buildStockSummaryFromFormLines,
  StockActionSummaryCard,
  StockActionSummaryData,
} from './StockActionSummaryCard';
import { useTranslation } from '../../i18n/LanguageContext';
import { useSupportView } from '../../lib/supportMode';
import {
  BusinessCommodity,
  DirectStockTransactionPayload,
  getWarehouseCommodities,
  postDirectStockTransaction,
  StockActualWeightUnit,
  StockPriceUnit,
  StockSubmissionItemInput,
  Warehouse,
  WarehouseCommodity,
} from '../../lib/api';
import {
  calculateStockEntryLineTotalPrice,
  calculateStockEntryTotalPrice,
} from './stock-entry-totals';
import {
  computeActualWeightKg,
  computeEstimatedWeightKg,
  isValidPositiveDecimal,
} from './stock-weights';

type DirectLine = {
  key: string;
  commodityId: string;
  quantity: string;
  unit: StockSubmissionItemInput['enteredUnit'];
  bagWeightKg: string;
  actualWeight: string;
  actualWeightUnit: StockActualWeightUnit | '';
  pricePerUnit: string;
  priceUnit: StockPriceUnit | '';
};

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

function createLine(commodityId = ''): DirectLine {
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
  };
}

function localDateInputValue(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function toItemInput(line: DirectLine): StockSubmissionItemInput {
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
  };
}

interface StockDirectEntryFormProps {
  warehouses: Warehouse[];
  commodities: BusinessCommodity[];
  onSubmitted?: () => void;
}

export const StockDirectEntryForm: React.FC<StockDirectEntryFormProps> = ({ warehouses, commodities, onSubmitted }) => {
  const { t } = useTranslation();
  const { isSupportView } = useSupportView();
  const copy = t.stockApprovals;
  const activeWarehouses = useMemo(() => warehouses.filter((warehouse) => warehouse.status.toUpperCase() === 'ACTIVE'), [warehouses]);
  const activeCommodities = useMemo(() => new Map(
    commodities.filter((commodity) => commodity.isActive).map((commodity) => [commodity.id, commodity.name])
  ), [commodities]);
  const [warehouseId, setWarehouseId] = useState('');
  const [assignedWarehouseId, setAssignedWarehouseId] = useState('');
  const [assignedCommodities, setAssignedCommodities] = useState<WarehouseCommodity[]>([]);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [transactionType, setTransactionType] = useState<'INWARD' | 'OUTWARD'>('INWARD');
  const [transactionDate, setTransactionDate] = useState(localDateInputValue);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderCity, setSenderCity] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverCity, setReceiverCity] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DirectLine[]>([createLine()]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successConfirmation, setSuccessConfirmation] = useState<{
    message: string;
    summary: StockActionSummaryData;
  } | null>(null);
  const pendingRequest = useRef<{ payload: string; key: string } | null>(null);

  useEffect(() => {
    let active = true;
    setAssignedCommodities([]);
    setAssignedWarehouseId('');
    setAssignmentError(null);
    if (!warehouseId) return () => { active = false; };
    setAssignmentLoading(true);
    void getWarehouseCommodities(warehouseId)
      .then((result) => {
        if (active) {
          setAssignedCommodities(result.commodities);
          setAssignedWarehouseId(warehouseId);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAssignmentError(error instanceof Error ? error.message : copy.directEntryError);
          setAssignedWarehouseId(warehouseId);
        }
      })
      .finally(() => {
        if (active) setAssignmentLoading(false);
      });
    return () => { active = false; };
  }, [copy.directEntryError, warehouseId]);

  useEffect(() => {
    if (!warehouseId || assignmentLoading || assignedWarehouseId !== warehouseId) return;
    const validIds = new Set(
      assignedCommodities
        .filter((item) => item.isActive && activeCommodities.has(item.commodityId))
        .map((item) => item.commodityId)
    );
    const firstCommodityId =
      assignedCommodities.find((item) => item.isActive && activeCommodities.has(item.commodityId))
        ?.commodityId || '';
    setLines((current) =>
      current.map((line) => {
        if (line.commodityId && validIds.has(line.commodityId)) {
          return line;
        }
        return { ...line, commodityId: firstCommodityId };
      })
    );
  }, [activeCommodities, assignedCommodities, assignedWarehouseId, assignmentLoading, warehouseId]);

  const selectableCommodities = useMemo(
    () =>
      assignedCommodities.filter(
        (item) => item.isActive && activeCommodities.has(item.commodityId)
      ),
    [activeCommodities, assignedCommodities]
  );

  const commodityDropdownOptions = useMemo(
    () =>
      warehouseId
        ? selectableCommodities.map((item) => ({
          value: item.commodityId,
          label: activeCommodities.get(item.commodityId) || item.name,
        }))
        : commodities
          .filter((commodity) => commodity.isActive)
          .map((commodity) => ({
            value: commodity.id,
            label: commodity.name,
          })),
    [activeCommodities, commodities, selectableCommodities, warehouseId]
  );
  const linesValid = lines.length > 0 && lines.every((line) => {
    if (!activeCommodities.has(line.commodityId) || !selectableCommodities.some((item) => item.commodityId === line.commodityId)) return false;
    if (!isValidPositiveDecimal(line.quantity, 3, 1_000_000)) return false;
    if (line.unit === 'BAG' && !isValidPositiveDecimal(line.bagWeightKg, 3, 10_000)) return false;
    if (line.actualWeight.trim() && (!isValidPositiveDecimal(line.actualWeight, 3, 1_000_000) || !line.actualWeightUnit)) return false;
    if (line.pricePerUnit.trim() && (!isValidPositiveDecimal(line.pricePerUnit, 4, Number.MAX_SAFE_INTEGER) || !line.priceUnit)) return false;
    return true;
  });
  const quantityLinesValid = lines.every((line) => (
    isValidPositiveDecimal(line.quantity, 3, 1_000_000)
    && (line.unit !== 'BAG' || isValidPositiveDecimal(line.bagWeightKg, 3, 10_000))
  ));
  const actualWeightLinesValid = lines.every((line) => (
    !line.actualWeight.trim() || (isValidPositiveDecimal(line.actualWeight, 3, 1_000_000) && Boolean(line.actualWeightUnit))
  ));
  const totalEstimatedQuantityKg = quantityLinesValid
    ? lines.reduce((total, line) => (
      total + (computeEstimatedWeightKg(line.quantity, line.unit, line.unit === 'BAG' ? line.bagWeightKg : null) || 0)
    ), 0)
    : null;
  const totalEffectiveQuantityKg = quantityLinesValid && actualWeightLinesValid
    ? lines.reduce((total, line) => {
      const estKg = computeEstimatedWeightKg(line.quantity, line.unit, line.unit === 'BAG' ? line.bagWeightKg : null) || 0;
      const actKg = line.actualWeight.trim() ? computeActualWeightKg(line.actualWeight, line.actualWeightUnit) : null;
      return total + (actKg ?? estKg);
    }, 0)
    : null;
  const totalPrice = calculateStockEntryTotalPrice(lines.map(toItemInput));

  const updateLine = (key: string, patch: Partial<DirectLine>) => {
    setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  };

  const reset = () => {
    setTransactionType('INWARD');
    setTransactionDate(localDateInputValue());
    setReferenceNumber('');
    setVehicleNumber('');
    setSenderName('');
    setSenderCity('');
    setReceiverName('');
    setReceiverCity('');
    setNotes('');
    setLines([createLine(selectableCommodities[0]?.commodityId || '')]);
    pendingRequest.current = null;
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!warehouseId || !transactionDate || !linesValid || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    setSuccessConfirmation(null);

    const payload: DirectStockTransactionPayload = {
      warehouseId,
      transactionType,
      transactionDate,
      idempotencyKey: '',
      referenceNumber: referenceNumber.trim() || null,
      vehicleNumber: vehicleNumber.trim() || null,
      senderName: transactionType === 'INWARD' ? senderName.trim() || null : null,
      senderCity: transactionType === 'INWARD' ? senderCity.trim() || null : null,
      receiverName: transactionType === 'OUTWARD' ? receiverName.trim() || null : null,
      receiverCity: transactionType === 'OUTWARD' ? receiverCity.trim() || null : null,
      notes: notes.trim() || null,
      items: lines.map(toItemInput),
    };
    const payloadKey = JSON.stringify({ ...payload, idempotencyKey: undefined });
    const key = pendingRequest.current?.payload === payloadKey
      ? pendingRequest.current.key
      : `owner-stock:${crypto.randomUUID()}`;
    pendingRequest.current = { payload: payloadKey, key };

    try {
      const result = await postDirectStockTransaction({ ...payload, idempotencyKey: key });
      const selectedWarehouse = activeWarehouses.find((w) => w.id === warehouseId);
      const commodityNameLookup = new Map<string, string>(activeCommodities);
      for (const item of selectableCommodities) {
        if (!commodityNameLookup.has(item.commodityId)) {
          commodityNameLookup.set(item.commodityId, item.name);
        }
      }
      const summary = buildStockSummaryFromFormLines({
        actionLabel: t.stockHistory.statusLabels.POSTED,
        actionBadgeTone: 'emerald',
        transactionType,
        transactionDate,
        warehouseName: selectedWarehouse?.name || warehouseId.slice(0, 8),
        documentNumber: result.transaction.document_number,
        referenceNumber,
        senderName,
        senderCity,
        receiverName,
        receiverCity,
        vehicleNumber,
        noteOrReasonLabel: copy.notes,
        noteOrReasonText: notes,
        lines,
        commodityNames: commodityNameLookup,
        partyLabels: {
          supplierLabel: copy.supplierName,
          customerLabel: copy.customerName,
        },
      });
      setSuccessConfirmation({
        message: copy.directEntrySuccess,
        summary,
      });
      reset();
      onSubmitted?.();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : copy.directEntryError);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-lg border border-[#E5E9EF] bg-white p-4 dark:border-[#2A2F38] dark:bg-[#181B20] sm:p-5">
      <header>
        <h2 className="text-base font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.directEntryTitle}</h2>
        <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">{copy.directEntryDescription}</p>
      </header>
      {errorMessage && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">
          {errorMessage}
        </p>
      )}
      <SuccessDialog
        isOpen={Boolean(successConfirmation)}
        title={copy.actionAlertTitles.DIRECT_POSTED}
        message={successConfirmation?.message || null}
        summary={
          successConfirmation?.summary ? (
            <StockActionSummaryCard data={successConfirmation.summary} />
          ) : null
        }
        onClose={() => setSuccessConfirmation(null)}
      />
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
            <span>{copy.selectWarehouse}</span>
            <FloatingCombobox
              ariaLabel={copy.selectWarehouse}
              required
              mutedPlaceholder
              value={warehouseId}
              placeholder={copy.selectWarehouse}
              onSelectOption={(value) => {
                setWarehouseId(value);
                if (!value) setLines([createLine()]);
              }}
              options={activeWarehouses.map((warehouse) => ({
                value: warehouse.id,
                label: warehouse.name,
                keywords: warehouse.warehouseCode,
              }))}
              triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
            />
          </div>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
            {copy.transactionTypeLabel}
            <FloatingSelect
              ariaLabel={copy.transactionTypeLabel}
              value={transactionType}
              onChange={(value) => setTransactionType(value as 'INWARD' | 'OUTWARD')}
              options={[{ value: 'INWARD', label: copy.inward }, { value: 'OUTWARD', label: copy.outward }]}
              triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
            />
          </label>
          <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
            <span>{copy.transactionDate}</span>
            <FloatingDatePicker
              required
              allowClear={false}
              ariaLabel={copy.transactionDate}
              value={transactionDate}
              onChange={setTransactionDate}
              triggerClassName="h-10 rounded-md"
            />
          </div>
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
            {copy.referenceNumber}
            <input value={referenceNumber} onChange={(event) => setReferenceNumber(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" />
          </label>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
            {copy.vehicleNumberLabel}
            <input value={vehicleNumber} onChange={(event) => setVehicleNumber(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" />
          </label>
          {transactionType === 'INWARD' ? (
            <>
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.supplierNameLabel}<input value={senderName} onChange={(event) => setSenderName(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.supplierCityLabel}<input value={senderCity} onChange={(event) => setSenderCity(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.customerNameLabel}<input value={receiverName} onChange={(event) => setReceiverName(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
              <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.customerCityLabel}<input value={receiverCity} onChange={(event) => setReceiverCity(event.target.value)} className="h-10 rounded-md border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
            </>
          )}
        </div>

        {assignmentLoading ? (
          <div role="status" aria-label={copy.loadingCommodities} className="py-1">
            <ChipRowSkeleton />
          </div>
        ) : null}
        {assignmentError ? <p role="alert" className="text-xs text-red-700 dark:text-red-300">{assignmentError}</p> : null}
        {!assignmentLoading && warehouseId && selectableCommodities.length === 0 && !assignmentError ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">{copy.noAssignedCommodities}</p>
        ) : null}

        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">{copy.commodityLines}</h3>
          <button type="button" disabled={!warehouseId || lines.length >= 200} onClick={() => setLines((current) => [...current, createLine(selectableCommodities[0]?.commodityId || '')])} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB]">
            <Plus className="h-4 w-4" />{copy.addLine}
          </button>
        </div>
        <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
          {lines.map((line, index) => {
            const quantityIsValid = isValidPositiveDecimal(line.quantity, 3, 1_000_000)
              && (line.unit !== 'BAG' || isValidPositiveDecimal(line.bagWeightKg, 3, 10_000));
            const lineEstimatedQuantityKg = quantityIsValid
              ? computeEstimatedWeightKg(line.quantity, line.unit, line.unit === 'BAG' ? line.bagWeightKg : null)
              : null;
            const rawActual = line.actualWeight.trim();
            const actualWeightValid = !rawActual || (isValidPositiveDecimal(rawActual, 3, 1_000_000) && Boolean(line.actualWeightUnit));
            const lineActualWeightKg = rawActual && actualWeightValid
              ? computeActualWeightKg(rawActual, line.actualWeightUnit)
              : null;
            const lineEffectiveQuantityKg = lineEstimatedQuantityKg !== null && actualWeightValid
              ? (lineActualWeightKg ?? lineEstimatedQuantityKg)
              : null;
            const lineTotalPrice = calculateStockEntryLineTotalPrice(toItemInput(line));
            return (
              <div key={line.key} className="space-y-3 py-3">
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-12">
                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-3">
                    <span>{copy.commodity}</span>
                    <FloatingCombobox
                      ariaLabel={copy.commodity}
                      required
                      mutedPlaceholder
                      value={line.commodityId}
                      placeholder={copy.selectCommodity}
                      emptyMessage={
                        warehouseId && !assignmentLoading && selectableCommodities.length === 0
                          ? copy.noAssignedCommodities
                          : undefined
                      }
                      onSelectOption={(value) => updateLine(line.key, { commodityId: value })}
                      options={commodityDropdownOptions}
                      triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
                    />
                  </div>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-1">{copy.quantityLabel}<input type="number" min="0.001" max="1000000" step="0.001" inputMode="decimal" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} {...typedNumberInputProps} className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">{copy.unit}<FloatingSelect ariaLabel={copy.unit} value={line.unit} onChange={(value) => updateLine(line.key, { unit: value as DirectLine['unit'] })} options={[{ value: 'BAG', label: 'BAG' }, { value: 'METRIC_TONNE', label: 'TONNE' }, { value: 'QUINTAL', label: 'QUINTAL' }, { value: 'KG', label: 'KG' }]} triggerClassName="h-10 rounded-md dark:bg-[#13161B]" /></label>
                  {line.unit === 'BAG' ? (
                    <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">{copy.bagWeightLabel}<input type="number" min="0.001" max="10000" step="0.001" inputMode="decimal" value={line.bagWeightKg} onChange={(event) => updateLine(line.key, { bagWeightKg: event.target.value })} {...typedNumberInputProps} className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
                  ) : <div className="hidden lg:block lg:col-span-2" />}
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-1">{copy.pricePerUnit}<input type="number" min="0.0001" step="0.0001" inputMode="decimal" value={line.pricePerUnit} onChange={(event) => updateLine(line.key, { pricePerUnit: event.target.value })} {...typedNumberInputProps} className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">{copy.priceUnit}<FloatingSelect ariaLabel={copy.priceUnit} value={line.priceUnit} placeholder={copy.selectPriceUnit} onChange={(value) => updateLine(line.key, { priceUnit: value as StockPriceUnit | '' })} options={['KG', 'QUINTAL', 'METRIC_TONNE', 'BAG'].map((value) => ({ value, label: value }))} triggerClassName="h-10 rounded-md dark:bg-[#13161B]" /></label>
                  <button type="button" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== line.key))} aria-label={`${copy.removeLine} ${index + 1}`} className="inline-flex h-10 w-10 items-center justify-center rounded-md text-[#64748B] hover:bg-red-50 disabled:opacity-40 dark:hover:bg-red-950/40 lg:col-span-1"><Trash2 className="h-4 w-4" /></button>
                  {line.pricePerUnit.trim() && (!isValidPositiveDecimal(line.pricePerUnit, 4, Number.MAX_SAFE_INTEGER) || !line.priceUnit) ? <p className="text-xs text-red-700 dark:text-red-300 sm:col-span-2 lg:col-span-12">{copy.priceError}</p> : null}
                </div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-12">
                  <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                    {t.employeeWarehouse.actualWeightLabel}
                    <input
                      type="number"
                      min="0.001"
                      max="1000000"
                      step="0.001"
                      inputMode="decimal"
                      value={line.actualWeight}
                      onChange={(event) => updateLine(line.key, { actualWeight: event.target.value })}
                      {...typedNumberInputProps}
                      className="no-number-spinner h-10 min-w-0 rounded-md border border-[#D7DEE7] bg-white px-2 text-sm font-normal text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                    />
                  </label>
                  <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] lg:col-span-2">
                    <span>{copy.actualWeightUnit}</span>
                    <FloatingSelect
                      ariaLabel={copy.actualWeightUnit}
                      value={line.actualWeightUnit}
                      placeholder={copy.selectActualWeightUnit}
                      onChange={(value) => updateLine(line.key, { actualWeightUnit: value as StockActualWeightUnit | '' })}
                      options={[
                        { value: 'METRIC_TONNE', label: 'Tonne' },
                        { value: 'QUINTAL', label: 'Quintal' },
                        { value: 'KG', label: 'KG' },
                      ]}
                      triggerClassName="h-10 rounded-md dark:bg-[#13161B]"
                    />
                  </div>
                  <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-3">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.lineTotalQuantity}</p>
                    <p className="mt-1 text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                      {lineEstimatedQuantityKg === null ? '—' : `${(lineEstimatedQuantityKg / 1000).toFixed(3)} T`}
                    </p>
                  </div>
                  <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-3">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{t.employeeWarehouse.lineEffectiveWeight}</p>
                    <p className="mt-1 text-sm font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                      {lineEffectiveQuantityKg === null ? '—' : `${(lineEffectiveQuantityKg / 1000).toFixed(3)} T`}
                    </p>
                  </div>
                  <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B] lg:col-span-2">
                    <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.lineTotalPrice}</p>
                    <p className="mt-1 text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                      {lineTotalPrice === null ? '—' : `₹${lineTotalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                    </p>
                  </div>
                </div>
                {rawActual && !actualWeightValid ? <p className="text-xs text-red-700 dark:text-red-300">{copy.actualWeightError}</p> : null}
                {lineEstimatedQuantityKg !== null && !rawActual ? <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">{t.employeeWarehouse.estimatedWeightUsedHint}</p> : null}
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF] pt-4 dark:border-[#2A2F38] sm:grid-cols-3">
          <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">{t.employeeWarehouse.totalEstimatedWeight}</p>
            <p className="mt-1 text-base font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
              {totalEstimatedQuantityKg === null ? '—' : `${(totalEstimatedQuantityKg / 1000).toFixed(3)} T`}
            </p>
          </div>
          <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">{t.employeeWarehouse.totalEffectiveWeight}</p>
            <p className="mt-1 text-base font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
              {totalEffectiveQuantityKg === null ? '—' : `${(totalEffectiveQuantityKg / 1000).toFixed(3)} T`}
            </p>
          </div>
          <div className="rounded-md bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
            <p className="text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">{copy.totalPrice}</p>
            <p className="mt-1 text-base font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
              {totalPrice === null ? '—' : `₹${totalPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </p>
          </div>
        </div>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">{copy.notesLabel}<textarea rows={2} value={notes} disabled={isSupportView} onChange={(event) => setNotes(event.target.value)} className="resize-y rounded-md border border-[#D7DEE7] bg-white px-3 py-2 text-sm font-normal text-[#202B36] disabled:opacity-60 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white" /></label>
        {isSupportView ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
            Read-only support mode: direct stock entry posting is disabled.
          </p>
        ) : (
          <button type="submit" disabled={!warehouseId || !linesValid || submitting || assignmentLoading || Boolean(assignmentError)} className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#15548A] px-4 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2C313A]">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{submitting ? copy.directEntrySubmitting : copy.directEntrySubmit}
          </button>
        )}
      </form>
    </section>
  );
};
