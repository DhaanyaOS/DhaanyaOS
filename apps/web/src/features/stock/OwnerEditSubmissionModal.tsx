import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Clock,
  Loader2,
  Lock,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { FloatingCombobox, FloatingComboboxOption } from '../../components/FloatingCombobox';
import { FloatingSelect, FloatingSelectOption } from '../../components/FloatingSelect';
import { FloatingModalPortal } from '../../components/FloatingModalPortal';
import { SkeletonBox } from '../../components/ShimmerSkeletons';
import { useActiveSnapshot } from '../../hooks/useAnimatedPresence';
import { useTranslation } from '../../i18n/LanguageContext';
import {
  getWarehouseCommodities,
  ownerEditStockSubmission,
  peekCachedWarehouseCommodities,
  StockActualWeightUnit,
  StockPriceUnit,
  StockSubmissionItemInput,
  StockSubmissionReviewResult,
  StockTransactionSubmission,
  StockTransactionSubmissionItem,
  Warehouse,
  WarehouseCommodity,
} from '../../lib/api';
import { calculateStockEntryLineTotalPrice, calculateStockEntryTotalPrice } from './stock-entry-totals';
import {
  computeActualWeightKg,
  computeEstimatedWeightKg,
  isValidPositiveDecimal,
} from './stock-weights';

type QuantityUnit = StockTransactionSubmissionItem['entered_unit'];

interface EditableLine {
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

export interface OwnerEditSubmissionModalProps {
  isOpen: boolean;
  submission: StockTransactionSubmission | null;
  items: StockTransactionSubmissionItem[];
  employeeName: string;
  warehouses: Warehouse[];
  onClose: () => void;
  onSaved: (result: StockSubmissionReviewResult) => void | Promise<void>;
}

function createEmptyLine(defaultCommodityId = ''): EditableLine {
  return {
    key: crypto.randomUUID(),
    commodityId: defaultCommodityId,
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

function mapSubmissionItemToEditableLine(item: StockTransactionSubmissionItem): EditableLine {
  return {
    key: item.id || crypto.randomUUID(),
    commodityId: item.commodity_id,
    quantity: String(item.entered_quantity),
    unit: item.entered_unit,
    bagWeightKg: item.bag_weight_kg === null || item.bag_weight_kg === undefined ? '' : String(item.bag_weight_kg),
    actualWeight:
      item.actual_weight === null || item.actual_weight === undefined ? '' : String(item.actual_weight),
    actualWeightUnit:
      (item.actual_weight_unit as string) === 'TONNE'
        ? 'METRIC_TONNE'
        : item.actual_weight_unit || '',
    pricePerUnit:
      item.price_per_unit === null || item.price_per_unit === undefined ? '' : String(item.price_per_unit),
    priceUnit: item.price_unit || '',
    sourceUnregisteredSubmissionId: item.source_unregistered_submission_id ?? null,
  };
}

function toSubmissionItemInput(line: EditableLine): StockSubmissionItemInput {
  const actualWeight = line.actualWeight.trim();
  const pricePerUnit = line.pricePerUnit.trim();
  return {
    commodityId: line.commodityId,
    enteredQuantity: line.quantity.trim(),
    enteredUnit: line.unit,
    bagWeightKg: line.unit === 'BAG' ? line.bagWeightKg.trim() : null,
    actualWeight: actualWeight || null,
    actualWeightUnit: actualWeight ? line.actualWeightUnit || null : null,
    pricePerUnit: pricePerUnit || null,
    priceUnit: pricePerUnit ? line.priceUnit || null : null,
    sourceUnregisteredSubmissionId: line.sourceUnregisteredSubmissionId,
  };
}

export const OwnerEditSubmissionModal: React.FC<OwnerEditSubmissionModalProps> = ({
  isOpen,
  submission,
  items,
  employeeName,
  warehouses,
  onClose,
  onSaved,
}) => {
  const { t } = useTranslation();
  const approvalsCopy = t.stockApprovals;
  const entryCopy = t.employeeWarehouse;

  const [warehouseId, setWarehouseId] = useState('');
  const [transactionType, setTransactionType] = useState<'INWARD' | 'OUTWARD'>('INWARD');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderCity, setSenderCity] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverCity, setReceiverCity] = useState('');
  const [notes, setNotes] = useState('');
  const [remark, setRemark] = useState('');
  const [lines, setLines] = useState<EditableLine[]>([]);

  const [warehouseCommodities, setWarehouseCommodities] = useState<WarehouseCommodity[]>([]);
  const [loadingCommodities, setLoadingCommodities] = useState(false);
  const [commodityLoadError, setCommodityLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const initializedSubmissionKeyRef = useRef<string | null>(null);

  const activeWarehouses = useMemo(
    () => warehouses.filter((wh) => (wh.status || '').toUpperCase() === 'ACTIVE'),
    [warehouses]
  );

  useEffect(() => {
    if (!isOpen || !submission) {
      initializedSubmissionKeyRef.current = null;
      return;
    }
    const nextKey = `${submission.id}:${submission.updated_at}`;
    if (initializedSubmissionKeyRef.current === nextKey) {
      return;
    }
    initializedSubmissionKeyRef.current = nextKey;
    setWarehouseId(submission.warehouse_id);
    setTransactionType(submission.transaction_type);
    setReferenceNumber(submission.reference_number || '');
    setVehicleNumber(submission.vehicle_number || '');
    setSenderName(submission.sender_name || '');
    setSenderCity(submission.sender_city || '');
    setReceiverName(submission.receiver_name || '');
    setReceiverCity(submission.receiver_city || '');
    setNotes(submission.notes || '');
    setRemark(submission.owner_remark || '');
    setLines(items.length > 0 ? items.map(mapSubmissionItemToEditableLine) : [createEmptyLine()]);
    setSaveError(null);
  }, [isOpen, items, submission]);

  useEffect(() => {
    if (!isOpen || !warehouseId) return;
    let cancelled = false;
    const cached = peekCachedWarehouseCommodities(warehouseId);
    if (cached) {
      setWarehouseCommodities(cached.commodities);
      setLoadingCommodities(false);
    } else {
      setLoadingCommodities(true);
    }
    setCommodityLoadError(null);

    void getWarehouseCommodities(warehouseId)
      .then((res) => {
        if (cancelled) return;
        setWarehouseCommodities(res.commodities || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setCommodityLoadError(err instanceof Error ? err.message : approvalsCopy.actionError);
      })
      .finally(() => {
        if (!cancelled) setLoadingCommodities(false);
      });

    return () => {
      cancelled = true;
    };
  }, [approvalsCopy.actionError, isOpen, warehouseId]);

  const activeCommodities = useMemo(
    () => warehouseCommodities.filter((c) => c.isActive),
    [warehouseCommodities]
  );

  // Clear or default any commodity selection that is no longer valid in the newly chosen warehouse
  useEffect(() => {
    if (loadingCommodities || activeCommodities.length === 0) return;
    const validIds = new Set(activeCommodities.map((c) => c.commodityId));
    setLines((current) =>
      current.map((line) => {
        if (line.commodityId && validIds.has(line.commodityId)) return line;
        return { ...line, commodityId: '' };
      })
    );
  }, [activeCommodities, loadingCommodities]);

  useEffect(() => {
    if (!isOpen) return;
    const { body } = document;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, saving]);

  const warehouseOptions = useMemo<FloatingComboboxOption[]>(
    () =>
      activeWarehouses.map((wh) => ({
        value: wh.id,
        label: wh.name,
        keywords: `${wh.warehouseCode} ${wh.city || ''} ${wh.state || ''}`,
        description: wh.warehouseCode,
      })),
    [activeWarehouses]
  );

  const commodityOptions = useMemo<FloatingComboboxOption[]>(
    () =>
      activeCommodities.map((comm) => ({
        value: comm.commodityId,
        label: comm.name,
      })),
    [activeCommodities]
  );

  const unitOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'BAG', label: 'BAG' },
      { value: 'KG', label: 'KG' },
      { value: 'QUINTAL', label: 'QUINTAL' },
      { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
    ],
    []
  );

  const actualWeightUnitOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'METRIC_TONNE', label: 'Tonne' },
      { value: 'QUINTAL', label: 'Quintal' },
      { value: 'KG', label: 'KG' },
    ],
    []
  );

  const priceUnitOptions = useMemo<FloatingSelectOption[]>(
    () => [
      { value: 'KG', label: 'KG' },
      { value: 'QUINTAL', label: 'QUINTAL' },
      { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
      { value: 'BAG', label: 'BAG' },
    ],
    []
  );

  const lineValidation = useMemo(() => {
    const validCommodityIds = new Set(activeCommodities.map((c) => c.commodityId));
    return lines.map((line) => {
      const hasCommodity = Boolean(line.commodityId && validCommodityIds.has(line.commodityId));
      const qtyValid = isValidPositiveDecimal(line.quantity, 3, 1_000_000);
      const bagValid =
        line.unit !== 'BAG' || isValidPositiveDecimal(line.bagWeightKg, 3, 10_000);
      const rawActual = line.actualWeight.trim();
      const actualValid =
        !rawActual ||
        (isValidPositiveDecimal(rawActual, 3, 1_000_000) && Boolean(line.actualWeightUnit));
      const rawPrice = line.pricePerUnit.trim();
      const priceValid =
        !rawPrice ||
        (/^[0-9]+(?:\.[0-9]{1,4})?$/.test(rawPrice) &&
          Number(rawPrice) > 0 &&
          Boolean(line.priceUnit));

      const estKg =
        qtyValid && bagValid
          ? computeEstimatedWeightKg(line.quantity, line.unit, line.unit === 'BAG' ? line.bagWeightKg : null)
          : null;
      const actKg =
        rawActual && actualValid
          ? computeActualWeightKg(line.actualWeight, line.actualWeightUnit)
          : null;
      const effKg = actKg ?? estKg;
      const valid = Boolean(hasCommodity && qtyValid && bagValid && actualValid && priceValid && effKg && effKg > 0);

      return {
        valid,
        hasCommodity,
        qtyValid,
        bagValid,
        actualValid,
        priceValid,
        estKg,
        actKg,
        effKg,
      };
    });
  }, [activeCommodities, lines]);

  const totalEstimatedKg = lineValidation.reduce((sum, v) => sum + (v.estKg ?? 0), 0);
  const allValidWeights = lineValidation.every((v) => v.effKg !== null && v.effKg > 0);
  const totalEffectiveKg = allValidWeights
    ? lineValidation.reduce((sum, v) => sum + (v.effKg ?? 0), 0)
    : null;
  const totalPrice = useMemo(
    () => calculateStockEntryTotalPrice(lines.map(toSubmissionItemInput)),
    [lines]
  );

  const getFirstValidationError = (): string | null => {
    if (commodityLoadError) return commodityLoadError;
    if (!warehouseId) return approvalsCopy.selectWarehouse;
    if (lines.length === 0) return approvalsCopy.actionError;
    for (let i = 0; i < lineValidation.length; i += 1) {
      const status = lineValidation[i];
      if (!status.hasCommodity) return `${approvalsCopy.commodity} (#${i + 1}): ${entryCopy.selectCommodity}`;
      if (!status.qtyValid) return `${approvalsCopy.quantity} (#${i + 1}): ${entryCopy.quantityError}`;
      if (!status.bagValid) return `${approvalsCopy.bagWeightLabel} (#${i + 1}): ${entryCopy.bagWeightError}`;
      if (!status.actualValid) return `${approvalsCopy.actualWeight} (#${i + 1}): ${approvalsCopy.actualWeightError}`;
      if (!status.priceValid) return `${approvalsCopy.pricePerUnit} (#${i + 1}): ${approvalsCopy.priceError}`;
      if (!status.effKg || status.effKg <= 0) return `${approvalsCopy.quantity} (#${i + 1}): ${entryCopy.quantityError}`;
    }
    return null;
  };

  const activeSubmission = useActiveSnapshot(submission, isOpen);

  if (!activeSubmission) {
    return null;
  }

  const isPending = activeSubmission.status === 'PENDING_APPROVAL';

  const updateLine = (key: string, patch: Partial<EditableLine>) => {
    setSaveError(null);
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || loadingCommodities || !activeSubmission) return;
    const validationError = getFirstValidationError();
    if (validationError) {
      setSaveError(validationError);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const result = await ownerEditStockSubmission(activeSubmission.id, {
        expectedUpdatedAt: activeSubmission.updated_at,
        warehouseId,
        transactionType,
        referenceNumber: referenceNumber.trim() || null,
        notes: notes.trim() || null,
        remark: remark.trim() || null,
        vehicleNumber: vehicleNumber.trim() || null,
        senderName: transactionType === 'INWARD' ? senderName.trim() || null : null,
        senderCity: transactionType === 'INWARD' ? senderCity.trim() || null : null,
        receiverName: transactionType === 'OUTWARD' ? receiverName.trim() || null : null,
        receiverCity: transactionType === 'OUTWARD' ? receiverCity.trim() || null : null,
        items: lines.map(toSubmissionItemInput),
      });
      await onSaved(result);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : approvalsCopy.actionError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FloatingModalPortal
      isOpen={Boolean(isOpen && submission)}
      onClose={onClose}
      disableBackdropClose={saving}
      ariaLabelledBy="owner-edit-submission-modal-title"
      backdropClassName="z-[105] p-3 sm:p-4 bg-slate-900/40 dark:bg-slate-950/65 backdrop-blur-[3px] overscroll-contain"
      panelClassName="w-full max-w-4xl max-h-[90dvh] flex flex-col rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] overflow-hidden"
    >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
          <div className="min-w-0">
            <div className="mb-1 h-1 w-8 rounded-full bg-[#F4B51B]" aria-hidden="true" />
            <h2
              id="owner-edit-submission-modal-title"
              className="text-base sm:text-lg font-extrabold text-[#202B36] dark:text-[#ECEEF2] truncate"
            >
              {isPending ? approvalsCopy.ownerEditAndVerifyTitle : approvalsCopy.ownerEditVerifiedTitle}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
              {isPending
                ? approvalsCopy.ownerEditAutoVerifyHint
                : approvalsCopy.ownerEditCutoffHint}
            </p>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t.workspace.closeDialog}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] disabled:opacity-50 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          id="owner-edit-submission-form"
          noValidate
          onSubmit={handleSubmit}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 space-y-5 dashboard-scrollbar"
        >
          {/* Locked Date & Time Strip */}
          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3.5 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 font-bold text-[#475569] dark:text-[#D1D5DB]">
                <Lock className="h-3.5 w-3.5 text-[#9A6700] dark:text-[#F4C452]" aria-hidden="true" />
                <span>{approvalsCopy.ownerEditLockedDateNotice}</span>
              </div>
              <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {approvalsCopy.employee}: {employeeName}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[#202B36] dark:text-[#ECEEF2]">
              <span>
                <strong className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.date}:</strong>{' '}
                {activeSubmission.transaction_date}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3 text-[#64748B] dark:text-[#9CA3AF]" aria-hidden="true" />
                <strong className="text-[#64748B] dark:text-[#9CA3AF]">{approvalsCopy.submittedAt}:</strong>{' '}
                {new Date(activeSubmission.submitted_at).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Header Fields */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB] sm:col-span-2">
              <span>{approvalsCopy.warehouse}</span>
              <FloatingCombobox
                ariaLabel={approvalsCopy.warehouse}
                value={warehouseId}
                placeholder={approvalsCopy.selectWarehouse}
                emptyMessage={t.stockHistory.noMatchingOption}
                onSelectOption={(nextId) => {
                  if (nextId) setWarehouseId(nextId);
                }}
                options={warehouseOptions}
                triggerClassName="h-10 rounded-lg"
              />
            </div>

            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                {approvalsCopy.transactionTypeLabel}
              </legend>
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
                      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-3 text-xs font-bold transition-colors ${
                        selected
                          ? 'bg-white text-[#15548A] shadow-xs dark:bg-[#20242C] dark:text-[#ECEEF2]'
                          : 'text-[#64748B] hover:text-[#202B36] dark:text-[#9CA3AF] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{type === 'INWARD' ? approvalsCopy.inward : approvalsCopy.outward}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              {approvalsCopy.referenceNumber}
              <input
                type="text"
                maxLength={200}
                value={referenceNumber}
                onChange={(event) => setReferenceNumber(event.target.value)}
                placeholder={entryCopy.referenceNumberPlaceholder}
                className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              {approvalsCopy.vehicleNumber}
              <input
                type="text"
                maxLength={200}
                value={vehicleNumber}
                onChange={(event) => setVehicleNumber(event.target.value)}
                placeholder={entryCopy.vehicleNumberPlaceholder}
                className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
              />
            </label>

            {transactionType === 'INWARD' ? (
              <>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {approvalsCopy.supplierName}
                  <input
                    type="text"
                    maxLength={200}
                    value={senderName}
                    onChange={(event) => setSenderName(event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {approvalsCopy.supplierCity}
                  <input
                    type="text"
                    maxLength={200}
                    value={senderCity}
                    onChange={(event) => setSenderCity(event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                  />
                </label>
              </>
            ) : (
              <>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {approvalsCopy.customerName}
                  <input
                    type="text"
                    maxLength={200}
                    value={receiverName}
                    onChange={(event) => setReceiverName(event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                  {approvalsCopy.customerCity}
                  <input
                    type="text"
                    maxLength={200}
                    value={receiverCity}
                    onChange={(event) => setReceiverCity(event.target.value)}
                    className="h-10 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
                  />
                </label>
              </>
            )}
          </div>

          {/* Commodity Lines */}
          <div className="space-y-3 border-t border-[#E5E9EF] pt-4 dark:border-[#2A2F38]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B] dark:text-[#9CA3AF]">
                {approvalsCopy.commodityLines}
              </h3>
              <button
                type="button"
                disabled={lines.length >= 200 || loadingCommodities || saving}
                onClick={() =>
                  setLines((current) => [
                    ...current,
                    createEmptyLine(activeCommodities[0]?.commodityId || ''),
                  ])
                }
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#D7DEE7] px-3 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{approvalsCopy.addLine}</span>
              </button>
            </div>

            {commodityLoadError && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                {commodityLoadError}
              </p>
            )}

            {loadingCommodities ? (
              <div
                role="status"
                aria-busy="true"
                aria-label={approvalsCopy.loadingCommodities}
                className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7]/65 p-3.5 space-y-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <SkeletonBox className="h-9 w-full rounded-lg" />
                  <SkeletonBox className="h-9 w-full rounded-lg" />
                  <SkeletonBox className="h-9 w-full rounded-lg" />
                  <SkeletonBox className="h-9 w-full rounded-lg" />
                </div>
              </div>
            ) : activeCommodities.length === 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                {approvalsCopy.noAssignedCommodities}
              </p>
            ) : (
              <div className="space-y-3">
                {lines.map((line, index) => {
                  const status = lineValidation[index];
                  const lineTotal = calculateStockEntryLineTotalPrice(toSubmissionItemInput(line));
                  return (
                    <article
                      key={line.key}
                      className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7]/65 p-3.5 space-y-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
                        <div className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{approvalsCopy.selectCommodity}</span>
                          <FloatingCombobox
                            ariaLabel={`${approvalsCopy.selectCommodity} ${index + 1}`}
                            value={line.commodityId}
                            placeholder={approvalsCopy.selectCommodity}
                            emptyMessage={t.stockHistory.noMatchingOption}
                            onSelectOption={(nextId) => updateLine(line.key, { commodityId: nextId })}
                            options={commodityOptions}
                            triggerClassName="h-9 rounded-lg text-xs"
                          />
                        </div>

                        <label className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {approvalsCopy.quantity}
                          <input
                            type="number"
                            min="0.001"
                            max="1000000"
                            step="0.001"
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                            {...typedNumberInputProps}
                            className="no-number-spinner h-9 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                          />
                        </label>

                        <div className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{approvalsCopy.unit}</span>
                          <FloatingSelect
                            ariaLabel={`${approvalsCopy.unit} ${index + 1}`}
                            value={line.unit}
                            onChange={(value) => {
                              const nextUnit = value as QuantityUnit;
                              updateLine(line.key, {
                                unit: nextUnit,
                                bagWeightKg: nextUnit === 'BAG' ? line.bagWeightKg : '',
                              });
                            }}
                            options={unitOptions}
                            triggerClassName="h-9 rounded-lg text-xs"
                          />
                        </div>

                        <div className="flex items-end gap-2">
                          {line.unit === 'BAG' ? (
                            <label className="flex flex-1 flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                              {approvalsCopy.bagWeightLabel}
                              <input
                                type="number"
                                min="0.001"
                                max="10000"
                                step="0.001"
                                inputMode="decimal"
                                value={line.bagWeightKg}
                                onChange={(event) =>
                                  updateLine(line.key, { bagWeightKg: event.target.value })
                                }
                                {...typedNumberInputProps}
                                className="no-number-spinner h-9 w-full rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                              />
                            </label>
                          ) : (
                            <div className="flex-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF] pb-2">
                              {entryCopy.notApplicable}
                            </div>
                          )}

                          <button
                            type="button"
                            disabled={lines.length <= 1 || saving}
                            onClick={() =>
                              setLines((current) => current.filter((item) => item.key !== line.key))
                            }
                            aria-label={approvalsCopy.removeLine}
                            title={approvalsCopy.removeLine}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D7DEE7] text-[#64748B] hover:border-red-300 hover:text-red-700 disabled:opacity-40 dark:border-[#2A2F38] dark:text-[#9CA3AF] dark:hover:border-red-900 dark:hover:text-red-300"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 border-t border-[#E5E9EF]/80 pt-3 sm:grid-cols-2 lg:grid-cols-6 items-end dark:border-[#2A2F38]">
                        <label className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {approvalsCopy.actualWeight}
                          <input
                            type="number"
                            min="0.001"
                            max="1000000"
                            step="0.001"
                            inputMode="decimal"
                            value={line.actualWeight}
                            onChange={(event) =>
                              updateLine(line.key, { actualWeight: event.target.value })
                            }
                            {...typedNumberInputProps}
                            className="no-number-spinner h-9 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                          />
                        </label>

                        <div className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{approvalsCopy.actualWeightUnit}</span>
                          <FloatingSelect
                            ariaLabel={`${approvalsCopy.actualWeightUnit} ${index + 1}`}
                            value={line.actualWeightUnit}
                            placeholder={approvalsCopy.selectActualWeightUnit}
                            onChange={(value) =>
                              updateLine(line.key, {
                                actualWeightUnit: value as StockActualWeightUnit | '',
                              })
                            }
                            options={actualWeightUnitOptions}
                            triggerClassName="h-9 rounded-lg text-xs"
                          />
                        </div>

                        <label className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          {approvalsCopy.pricePerUnit}
                          <input
                            type="number"
                            min="0.0001"
                            step="0.0001"
                            inputMode="decimal"
                            value={line.pricePerUnit}
                            onChange={(event) =>
                              updateLine(line.key, { pricePerUnit: event.target.value })
                            }
                            {...typedNumberInputProps}
                            className="no-number-spinner h-9 rounded-lg border border-[#D7DEE7] bg-white px-3 text-sm font-normal text-[#202B36] outline-none focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-white"
                          />
                        </label>

                        <div className="flex flex-col gap-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
                          <span>{approvalsCopy.priceUnit}</span>
                          <FloatingSelect
                            ariaLabel={`${approvalsCopy.priceUnit} ${index + 1}`}
                            value={line.priceUnit}
                            placeholder={approvalsCopy.selectPriceUnit}
                            onChange={(value) =>
                              updateLine(line.key, { priceUnit: value as StockPriceUnit | '' })
                            }
                            options={priceUnitOptions}
                            triggerClassName="h-9 rounded-lg text-xs"
                          />
                        </div>

                        <div className="rounded-lg bg-white px-3 py-1.5 dark:bg-[#181B20]">
                          <p className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                            {approvalsCopy.effectiveWeight}
                          </p>
                          <p className="text-xs font-extrabold tabular-nums text-[#15548A] dark:text-[#ECEEF2]">
                            {status.effKg !== null ? `${(status.effKg / 1000).toFixed(3)} T` : '—'}
                          </p>
                        </div>

                        <div className="rounded-lg bg-white px-3 py-1.5 dark:bg-[#181B20]">
                          <p className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                            {approvalsCopy.totalPrice}
                          </p>
                          <p className="text-xs font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                            {lineTotal !== null
                              ? `₹${lineTotal.toLocaleString('en-IN', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}`
                              : '—'}
                          </p>
                        </div>
                      </div>

                      {!status.qtyValid && line.quantity.trim() !== '' && (
                        <p className="text-[11px] text-red-700 dark:text-red-300">
                          {entryCopy.quantityError}
                        </p>
                      )}
                      {!status.bagValid && line.bagWeightKg.trim() !== '' && (
                        <p className="text-[11px] text-red-700 dark:text-red-300">
                          {entryCopy.bagWeightError}
                        </p>
                      )}
                      {!status.actualValid && (
                        <p className="text-[11px] text-red-700 dark:text-red-300">
                          {approvalsCopy.actualWeightError}
                        </p>
                      )}
                      {!status.priceValid && (
                        <p className="text-[11px] text-red-700 dark:text-red-300">
                          {approvalsCopy.priceError}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Notes + Owner Remark + Summary */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#E5E9EF] pt-4 sm:grid-cols-2 dark:border-[#2A2F38]">
            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              {approvalsCopy.notes}
              <textarea
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={entryCopy.notesPlaceholder}
                className="min-h-16 resize-y rounded-lg border border-[#D7DEE7] bg-white px-3 py-2 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              {approvalsCopy.ownerRemarkOptionalLabel}
              <textarea
                rows={2}
                maxLength={2000}
                value={remark}
                onChange={(event) => setRemark(event.target.value)}
                placeholder={approvalsCopy.ownerRemarkPlaceholder}
                className="min-h-16 resize-y rounded-lg border border-[#D7DEE7] bg-white px-3 py-2 text-sm font-normal text-[#202B36] outline-none placeholder:text-[#94A3B8] focus:border-[#258DB1] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
              <p className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {entryCopy.totalEstimatedWeight}
              </p>
              <p className="text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                {totalEstimatedKg > 0 ? `${(totalEstimatedKg / 1000).toFixed(3)} T` : '—'}
              </p>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
              <p className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {entryCopy.totalEffectiveWeight}
              </p>
              <p className="text-sm font-extrabold tabular-nums text-[#15548A] dark:text-[#ECEEF2]">
                {totalEffectiveKg !== null ? `${(totalEffectiveKg / 1000).toFixed(3)} T` : '—'}
              </p>
            </div>
            <div className="rounded-lg bg-[#F7F8F7] px-3 py-2 dark:bg-[#13161B]">
              <p className="text-[10px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                {entryCopy.totalPrice}
              </p>
              <p className="text-sm font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                {totalPrice !== null
                  ? `₹${totalPrice.toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`
                  : '—'}
              </p>
            </div>
          </div>

        </form>

        <div className="shrink-0 space-y-3 border-t border-[#E5E9EF] bg-white px-5 py-3.5 dark:border-[#2A2F38] dark:bg-[#181B20]">
          {saveError && (
            <p
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200"
            >
              {saveError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#D7DEE7] px-4 text-xs font-semibold text-[#475569] hover:bg-[#F7F8F7] disabled:opacity-50 dark:border-[#2A2F38] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
            >
              {t.warehouses.cancelButton}
            </button>
            <button
              type="submit"
              form="owner-edit-submission-form"
              disabled={saving || loadingCommodities}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {isPending
                  ? approvalsCopy.saveAndVerifyButton
                  : approvalsCopy.saveVerifiedChangesButton}
              </span>
            </button>
          </div>
        </div>
    </FloatingModalPortal>
  );
};
