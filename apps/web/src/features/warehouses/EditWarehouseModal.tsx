import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Hash,
  Loader2,
  MapPin,
  Package,
  X,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { FormInput } from '../../components/FormInput';
import { FloatingSelect } from '../../components/FloatingSelect';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  CommodityMultiSelect,
  InlineCreateCommodityResult,
  PreselectedInactiveCommodity,
} from '../../components/CommodityMultiSelect';
import { ROUTES } from '../../lib/routes';
import {
  assignWarehouseCommodities,
  BusinessCommodity,
  createCommodity,
  getCommodities,
  getWarehouseCommodities,
  removeWarehouseCommodity,
  updateWarehouse,
  Warehouse,
} from '../../lib/api';

export type CapacityUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE';

const CAPACITY_UNIT_FACTORS: Record<CapacityUnit, number> = {
  KG: 1,
  QUINTAL: 100,
  METRIC_TONNE: 1000,
};

export function parseCapacityInputToKg(
  rawValue: string,
  unit: CapacityUnit
): { valid: boolean; capacityKg: number | null } {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { valid: true, capacityKg: null };
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return { valid: false, capacityKg: null };
  }
  const normalizedKg = Math.round(numeric * CAPACITY_UNIT_FACTORS[unit] * 1000) / 1000;
  if (!Number.isFinite(normalizedKg) || normalizedKg <= 0 || normalizedKg > 1_000_000_000) {
    return { valid: false, capacityKg: null };
  }
  return { valid: true, capacityKg: normalizedKg };
}

export function formatCapacityKgForInput(
  capacityKg: number | null | undefined
): { value: string; unit: CapacityUnit } {
  if (capacityKg === null || capacityKg === undefined || !Number.isFinite(capacityKg) || capacityKg <= 0) {
    return { value: '', unit: 'KG' };
  }
  const milliKg = Math.round(capacityKg * 1000);
  if (milliKg % 1_000_000 === 0) {
    return { value: String(milliKg / 1_000_000), unit: 'METRIC_TONNE' };
  }
  if (milliKg % 100_000 === 0) {
    return { value: String(milliKg / 100_000), unit: 'QUINTAL' };
  }
  return { value: String(capacityKg), unit: 'KG' };
}

interface WarehouseEditValues {
  name: string;
  address: string;
  city: string;
  state: string;
  storageFocus: string;
  totalCapacity: string;
  capacityUnit: CapacityUnit;
}

interface WarehouseEditErrors {
  name?: string;
  totalCapacity?: string;
}

interface EditWarehouseModalProps {
  warehouse: Warehouse | null;
  isOpen: boolean;
  canManageWarehouses?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void | Promise<void>;
  onPartialUpdate?: () => void | Promise<void>;
}

/**
 * Centered floating modal for editing an existing warehouse in place on any page,
 * paired with a Save Changes confirmation dialog across all screen sizes.
 */
export const EditWarehouseModal: React.FC<EditWarehouseModalProps> = ({
  warehouse,
  isOpen,
  canManageWarehouses = true,
  onClose,
  onSaved,
  onPartialUpdate,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [values, setValues] = useState<WarehouseEditValues>({
    name: '',
    address: '',
    city: '',
    state: '',
    storageFocus: '',
    totalCapacity: '',
    capacityUnit: 'KG',
  });
  const [touchedName, setTouchedName] = useState(false);
  const [errors, setErrors] = useState<WarehouseEditErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const [availableCommodities, setAvailableCommodities] = useState<BusinessCommodity[]>([]);
  const [preselectedInactiveCommodities, setPreselectedInactiveCommodities] = useState<
    PreselectedInactiveCommodity[]
  >([]);
  const [initialAssignedCommodityIds, setInitialAssignedCommodityIds] = useState<string[]>([]);
  const [selectedCommodityIds, setSelectedCommodityIds] = useState<string[]>([]);
  const [isLoadingCommodities, setIsLoadingCommodities] = useState(false);
  const [commoditiesLoadError, setCommoditiesLoadError] = useState<string | null>(null);

  const validateForm = useCallback(
    (formVals: WarehouseEditValues): WarehouseEditErrors => {
      const nextErrors: WarehouseEditErrors = {};
      const trimmedName = formVals.name.trim();

      if (!trimmedName) {
        nextErrors.name = t.validation.warehouseNameRequired;
      } else if (trimmedName.length < 2) {
        nextErrors.name = t.validation.warehouseNameMinLength;
      }

      const capCheck = parseCapacityInputToKg(formVals.totalCapacity, formVals.capacityUnit);
      if (!capCheck.valid) {
        nextErrors.totalCapacity = t.warehouses.capacityError;
      }

      return nextErrors;
    },
    [
      t.validation.warehouseNameMinLength,
      t.validation.warehouseNameRequired,
      t.warehouses.capacityError,
    ]
  );

  const loadCommoditiesForWarehouse = useCallback(
    async (warehouseId: string) => {
      setIsLoadingCommodities(true);
      setCommoditiesLoadError(null);
      try {
        const [activeRes, assignedRes] = await Promise.all([
          getCommodities(undefined, { activeOnly: true }),
          getWarehouseCommodities(warehouseId),
        ]);
        const activeList = (activeRes.commodities || []).filter((c) => c.isActive);
        const assignedList = assignedRes.commodities || [];
        const activeIdSet = new Set(activeList.map((c) => c.id));

        const assignedIds = assignedList.map((c) => c.commodityId);
        const inactiveAssigned = assignedList
          .filter((c) => !c.isActive || !activeIdSet.has(c.commodityId))
          .map((c) => ({ id: c.commodityId, name: c.name }));

        setAvailableCommodities(activeList);
        setPreselectedInactiveCommodities(inactiveAssigned);
        setInitialAssignedCommodityIds(assignedIds);
        setSelectedCommodityIds(assignedIds);
      } catch (err) {
        setCommoditiesLoadError(
          err instanceof Error ? err.message : t.warehouses.loadCommoditiesError
        );
      } finally {
        setIsLoadingCommodities(false);
      }
    },
    [t.warehouses.loadCommoditiesError]
  );

  useEffect(() => {
    if (!isOpen || !warehouse) return;

    const formattedCapacity = formatCapacityKgForInput(warehouse.totalCapacityKg);
    setValues({
      name: warehouse.name || '',
      address: warehouse.address || '',
      city: warehouse.city || '',
      state: warehouse.state || '',
      storageFocus: warehouse.storageFocus || '',
      totalCapacity: formattedCapacity.value,
      capacityUnit: formattedCapacity.unit,
    });
    setTouchedName(false);
    setErrors({});
    setFormError(null);
    setConfirmSaveOpen(false);
    setAvailableCommodities([]);
    setPreselectedInactiveCommodities([]);
    setInitialAssignedCommodityIds([]);
    setSelectedCommodityIds([]);
    void loadCommoditiesForWarehouse(warehouse.id);
  }, [isOpen, loadCommoditiesForWarehouse, warehouse]);

  const modalVisible = isOpen && warehouse !== null && canManageWarehouses;

  useEffect(() => {
    if (!modalVisible) return;

    const { body } = document;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting && !confirmSaveOpen) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modalVisible, isSubmitting, confirmSaveOpen, onClose]);

  const handleChange = (field: keyof WarehouseEditValues, value: string) => {
    const updated = { ...values, [field]: value } as WarehouseEditValues;
    setValues(updated);
    setFormError(null);

    if (
      (field === 'name' && touchedName) ||
      field === 'totalCapacity' ||
      field === 'capacityUnit'
    ) {
      const nextErrors = validateForm(updated);
      setErrors((prev) => ({
        ...prev,
        ...(field === 'name' ? { name: nextErrors.name } : {}),
        ...(field === 'totalCapacity' || field === 'capacityUnit'
          ? { totalCapacity: nextErrors.totalCapacity }
          : {}),
      }));
    }
  };

  const refreshActiveCatalogue = useCallback(async (fallbackCommodity?: BusinessCommodity) => {
    try {
      const activeRes = await getCommodities(undefined, { activeOnly: true });
      const activeList = (activeRes.commodities || []).filter((c) => c.isActive);
      setAvailableCommodities(activeList);
    } catch {
      if (fallbackCommodity) {
        setAvailableCommodities((prev) =>
          prev.some((c) => c.id === fallbackCommodity.id) ? prev : [...prev, fallbackCommodity]
        );
      }
    }
  }, []);

  const syncWarehouseAssignmentsFromBackend = useCallback(async (warehouseId: string) => {
    try {
      const assignedRes = await getWarehouseCommodities(warehouseId);
      const assignedList = assignedRes.commodities || [];
      setInitialAssignedCommodityIds(assignedList.map((c) => c.commodityId));
    } catch {
      // Keep existing state if backend refresh fails
    }
  }, []);

  const handleCreateInlineCommodity = async (
    name: string
  ): Promise<InlineCreateCommodityResult> => {
    if (!canManageWarehouses || !warehouse) {
      return {
        status: 'error',
        message: t.warehouses.permissionDenied,
      };
    }

    let created: BusinessCommodity;
    try {
      created = await createCommodity(name);
    } catch (err) {
      const apiErr = err as Error & { code?: string; status?: number };
      if (apiErr.code === 'DUPLICATE_COMMODITY' || apiErr.status === 409) {
        await refreshActiveCatalogue();
        return {
          status: 'duplicate',
          message: t.warehouses.inlineCommodityDuplicateError,
        };
      }
      return {
        status: 'error',
        message: apiErr.message || t.auth.genericError,
      };
    }

    await refreshActiveCatalogue(created);

    try {
      await assignWarehouseCommodities(warehouse.id, [created.id]);
      await syncWarehouseAssignmentsFromBackend(warehouse.id);
      setSelectedCommodityIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      return {
        status: 'created',
        message: t.warehouses.inlineCommodityCreatedAssigned.replace('{name}', created.name),
        createdCommodity: created,
      };
    } catch {
      await syncWarehouseAssignmentsFromBackend(warehouse.id);
      return {
        status: 'assign_failed',
        message: t.warehouses.inlineCommodityAssignFailedError.replace('{name}', created.name),
        createdCommodity: created,
      };
    }
  };

  const handleRetryInlineAssignment = async (
    commodity: BusinessCommodity
  ): Promise<InlineCreateCommodityResult> => {
    if (!warehouse) {
      return {
        status: 'error',
        message: t.auth.genericError,
      };
    }

    try {
      await assignWarehouseCommodities(warehouse.id, [commodity.id]);
      await syncWarehouseAssignmentsFromBackend(warehouse.id);
      setSelectedCommodityIds((prev) =>
        prev.includes(commodity.id) ? prev : [...prev, commodity.id]
      );
      return {
        status: 'created',
        message: t.warehouses.inlineCommodityCreatedAssigned.replace('{name}', commodity.name),
        createdCommodity: commodity,
      };
    } catch {
      await syncWarehouseAssignmentsFromBackend(warehouse.id);
      return {
        status: 'assign_failed',
        message: t.warehouses.inlineCommodityAssignFailedError.replace('{name}', commodity.name),
        createdCommodity: commodity,
      };
    }
  };

  const executeSave = async () => {
    if (isSubmitting || !warehouse) return;
    setIsSubmitting(true);

    const capacityParsed = parseCapacityInputToKg(values.totalCapacity, values.capacityUnit);
    const payload = {
      name: values.name.trim(),
      address: values.address.trim() || undefined,
      city: values.city.trim() || undefined,
      state: values.state.trim() || undefined,
      storageFocus: values.storageFocus.trim() || undefined,
      totalCapacityKg: capacityParsed.capacityKg,
    };

    try {
      await updateWarehouse(warehouse.id, payload);

      const initialSet = new Set(initialAssignedCommodityIds);
      const selectedSet = new Set(selectedCommodityIds);
      const activeIdSet = new Set(
        availableCommodities.filter((c) => c.isActive).map((c) => c.id)
      );

      const toAdd = selectedCommodityIds.filter(
        (id) => !initialSet.has(id) && activeIdSet.has(id)
      );
      const toRemove = initialAssignedCommodityIds.filter((id) => !selectedSet.has(id));

      let hasAssignmentFailure = false;

      if (toAdd.length > 0) {
        try {
          await assignWarehouseCommodities(warehouse.id, toAdd);
        } catch {
          hasAssignmentFailure = true;
        }
      }

      if (toRemove.length > 0) {
        const removeResults = await Promise.allSettled(
          toRemove.map((cid) => removeWarehouseCommodity(warehouse.id, cid))
        );
        if (removeResults.some((r) => r.status === 'rejected')) {
          hasAssignmentFailure = true;
        }
      }

      if (hasAssignmentFailure) {
        await onPartialUpdate?.();
        await loadCommoditiesForWarehouse(warehouse.id);
        setFormError(t.warehouses.updatePartialAssignmentError);
        return;
      }

      await onSaved(t.warehouses.updateSuccess);
    } catch (err) {
      const apiErr = err as Error & { code?: string; status?: number };
      if (apiErr.code === 'DUPLICATE_WAREHOUSE_CODE' || apiErr.status === 409) {
        setFormError(apiErr.message || t.warehouses.duplicateCodeError);
      } else if (apiErr.code === 'FORBIDDEN' || apiErr.status === 403) {
        setFormError(t.warehouses.permissionDenied);
      } else {
        setFormError(apiErr.message || t.auth.genericError);
      }
    } finally {
      setConfirmSaveOpen(false);
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setTouchedName(true);
    setFormError(null);

    const validationErrors = validateForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setConfirmSaveOpen(true);
  };

  if (!modalVisible || !warehouse || typeof document === 'undefined') {
    return null;
  }

  return (
    <>
      {createPortal(
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain"
          onClick={() => {
            if (!isSubmitting && !confirmSaveOpen) onClose();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-warehouse-modal-title"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15"
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38] sm:px-6">
              <div className="min-w-0">
                <div className="mb-1.5 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
                <h2
                  id="edit-warehouse-modal-title"
                  className="text-lg font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2] sm:text-xl"
                >
                  {t.warehouses.editFormTitle}
                </h2>
                <p className="mt-1 text-xs text-[#64748B] dark:text-[#9CA3AF] sm:text-sm">
                  {t.warehouses.editFormSubtitle}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                aria-label={t.workspace.closeDialog}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2] dark:focus:ring-[#38BDF8]/30"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="dashboard-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6">
              <div className="mb-5 p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] flex items-center justify-between gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                  {t.warehouses.codeInputLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] text-xs font-mono font-bold text-[#15548A] dark:text-[#E5E7EB]">
                  <Hash className="w-3.5 h-3.5" />
                  <span>{warehouse.warehouseCode}</span>
                </span>
              </div>

              {formError && (
                <div
                  className="mb-5 p-4 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-3"
                  role="alert"
                >
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <span className="font-semibold">{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormInput
                    id="edit-warehouse-name-input"
                    label={t.warehouses.nameLabel}
                    type="text"
                    value={values.name}
                    disabled={isSubmitting}
                    placeholder={t.warehouses.namePlaceholder}
                    error={touchedName ? errors.name : undefined}
                    onChange={(e) => handleChange('name', e.target.value)}
                    onBlur={() => {
                      setTouchedName(true);
                      setErrors(validateForm(values));
                    }}
                    leftIcon={<Building2 className="w-4 h-4" />}
                  />

                  <FormInput
                    id="edit-warehouse-storage-focus-input"
                    label={t.warehouses.storageFocusLabel}
                    type="text"
                    value={values.storageFocus}
                    disabled={isSubmitting}
                    placeholder={t.warehouses.storageFocusPlaceholder}
                    onChange={(e) => handleChange('storageFocus', e.target.value)}
                    leftIcon={<Package className="w-4 h-4" />}
                  />
                </div>

                <FormInput
                  id="edit-warehouse-address-input"
                  label={t.warehouses.addressInputLabel}
                  type="text"
                  value={values.address}
                  disabled={isSubmitting}
                  placeholder={t.warehouses.addressPlaceholder}
                  onChange={(e) => handleChange('address', e.target.value)}
                  leftIcon={<MapPin className="w-4 h-4" />}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormInput
                    id="edit-warehouse-city-input"
                    label={t.warehouses.cityLabel}
                    type="text"
                    value={values.city}
                    disabled={isSubmitting}
                    placeholder={t.warehouses.cityPlaceholder}
                    onChange={(e) => handleChange('city', e.target.value)}
                  />

                  <FormInput
                    id="edit-warehouse-state-input"
                    label={t.warehouses.stateLabel}
                    type="text"
                    value={values.state}
                    disabled={isSubmitting}
                    placeholder={t.warehouses.statePlaceholder}
                    onChange={(e) => handleChange('state', e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <FormInput
                      id="edit-warehouse-capacity-input"
                      label={t.warehouses.capacityLabel}
                      type="number"
                      min="0.001"
                      max="1000000000"
                      step="0.001"
                      inputMode="decimal"
                      value={values.totalCapacity}
                      disabled={isSubmitting}
                      placeholder={t.warehouses.capacityPlaceholder}
                      error={errors.totalCapacity}
                      onChange={(e) => handleChange('totalCapacity', e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-warehouse-capacity-unit"
                      className="block text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]"
                    >
                      {t.warehouses.capacityUnitLabel}
                    </label>
                    <FloatingSelect
                      id="edit-warehouse-capacity-unit"
                      ariaLabel={t.warehouses.capacityUnitLabel}
                      value={values.capacityUnit}
                      disabled={isSubmitting}
                      onChange={(nextValue) => handleChange('capacityUnit', nextValue)}
                      options={[
                        { value: 'KG', label: 'KG' },
                        { value: 'QUINTAL', label: 'QUINTAL' },
                        { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
                      ]}
                      triggerClassName="h-[46px] dark:bg-[#13161B]"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF] -mt-2">
                  {t.warehouses.capacityHelp}
                </p>

                <CommodityMultiSelect
                  availableCommodities={availableCommodities}
                  preselectedInactiveCommodities={preselectedInactiveCommodities}
                  selectedIds={selectedCommodityIds}
                  onChange={setSelectedCommodityIds}
                  isLoading={isLoadingCommodities}
                  error={commoditiesLoadError}
                  onRetry={() => void loadCommoditiesForWarehouse(warehouse.id)}
                  disabled={isSubmitting}
                  onNavigateToCatalogue={() => {
                    onClose();
                    navigate(ROUTES.OWNER.COMMODITIES);
                  }}
                  canCreateInline={canManageWarehouses}
                  onCreateInlineCommodity={handleCreateInlineCommodity}
                  onRetryInlineAssignment={handleRetryInlineAssignment}
                />

                <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={onClose}
                    className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#222730] transition-colors disabled:opacity-50"
                  >
                    {t.warehouses.cancelButton}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || isLoadingCommodities}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed group"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.warehouses.savingChanges}</span>
                      </>
                    ) : (
                      <>
                        <span>{t.warehouses.saveChanges}</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>,
        document.body
      )}

      <ConfirmDialog
        isOpen={confirmSaveOpen}
        title={t.warehouses.saveConfirmTitle}
        detail={
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38]">
                {warehouse.warehouseCode}
              </span>
              <span>{values.name.trim() || warehouse.name}</span>
            </div>
            <div className="text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
              {[
                values.city.trim() || values.state.trim()
                  ? [values.city.trim(), values.state.trim()].filter(Boolean).join(', ')
                  : null,
                values.totalCapacity.trim()
                  ? `${values.totalCapacity.trim()} ${values.capacityUnit}`
                  : null,
                t.warehouses.selectedCommoditiesCount.replace(
                  '{count}',
                  String(selectedCommodityIds.length)
                ),
              ]
                .filter(Boolean)
                .join(' • ')}
            </div>
          </div>
        }
        message={t.warehouses.saveConfirmDesc}
        confirmLabel={t.warehouses.saveChanges}
        cancelLabel={t.warehouses.cancelButton}
        isConfirming={isSubmitting}
        onConfirm={() => void executeSave()}
        onCancel={() => {
          if (!isSubmitting) setConfirmSaveOpen(false);
        }}
      />
    </>
  );
};
