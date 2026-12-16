import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Warehouse as WarehouseIcon,
  Plus,
  MapPin,
  Hash,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Building2,
  X,
  ArrowRight,
  Pencil,
  Package,
  Info,
  Users,
} from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { getStockLevelColors } from '../../lib/colorPalette';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FormInput } from '../../components/FormInput';
import { FloatingSelect } from '../../components/FloatingSelect';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  WarehouseCardsSkeleton,
} from '../../components/ShimmerSkeletons';
import {
  CommodityMultiSelect,
  PreselectedInactiveCommodity,
  InlineCreateCommodityResult,
} from '../../components/CommodityMultiSelect';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import {
  getCurrentBusiness,
  getWarehouses,
  getStockOverview,
  createWarehouse,
  updateWarehouse,
  getCommodities,
  createCommodity,
  getWarehouseCommodities,
  assignWarehouseCommodities,
  removeWarehouseCommodity,
  BusinessData,
  Warehouse,
  BusinessCommodity,
  StockOverviewResponse,
} from '../../lib/api';
import { formatStockTonnes } from '../employees/useEmployeeWorkspace';

type CapacityUnit = 'KG' | 'QUINTAL' | 'METRIC_TONNE';

const CAPACITY_UNIT_FACTORS: Record<CapacityUnit, number> = {
  KG: 1,
  QUINTAL: 100,
  METRIC_TONNE: 1000,
};

function parseCapacityInputToKg(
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

interface WarehouseFormValues {
  name: string;
  address: string;
  city: string;
  state: string;
  storageFocus: string;
  totalCapacity: string;
  capacityUnit: CapacityUnit;
}

interface WarehouseFormErrors {
  name?: string;
  totalCapacity?: string;
}

export const WarehousesPage: React.FC = () => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const loadRequestIdRef = useRef(0);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [stockOverview, setStockOverview] = useState<StockOverviewResponse | null>(null);
  const [stockOverviewError, setStockOverviewError] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string>('OWNER');
  const [loadError, setLoadError] = useState<string | null>(null);

  // Shared Create / Edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<Warehouse | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [values, setValues] = useState<WarehouseFormValues>({
    name: '',
    address: '',
    city: '',
    state: '',
    storageFocus: '',
    totalCapacity: '',
    capacityUnit: 'KG',
  });
  const [touchedName, setTouchedName] = useState(false);
  const [errors, setErrors] = useState<WarehouseFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [partialWarning, setPartialWarning] = useState<string | null>(null);

  // Commodity assignment state inside Create / Edit form
  const [availableCommodities, setAvailableCommodities] = useState<BusinessCommodity[]>([]);
  const [preselectedInactiveCommodities, setPreselectedInactiveCommodities] = useState<
    PreselectedInactiveCommodity[]
  >([]);
  const [initialAssignedCommodityIds, setInitialAssignedCommodityIds] = useState<string[]>([]);
  const [selectedCommodityIds, setSelectedCommodityIds] = useState<string[]>([]);
  const [isLoadingCommodities, setIsLoadingCommodities] = useState(false);
  const [commoditiesLoadError, setCommoditiesLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const requestId = ++loadRequestIdRef.current;
    try {
      setLoadError(null);
      const businessRes = await getCurrentBusiness();
      if (loadRequestIdRef.current !== requestId) return;
      if (!businessRes?.hasBusiness || !businessRes.business) {
        navigate(ROUTES.ONBOARDING, { replace: true });
        return;
      }

      setBusiness(businessRes.business);
      const role = (businessRes.business.role || '').toUpperCase();
      if (role === 'EMPLOYEE' || (role !== 'OWNER' && role !== 'ADMIN')) {
        navigate(getRoleHomeRoute(role), { replace: true });
        return;
      }

      setUserRole(role);

      const [warehouseResult, stockResult] = await Promise.allSettled([
        getWarehouses(),
        getStockOverview({ includeInactive: true }),
      ]);
      if (loadRequestIdRef.current !== requestId) return;
      if (warehouseResult.status === 'rejected') {
        throw warehouseResult.reason;
      }

      const warehouseRes = warehouseResult.value;
      const loadedWarehouses = warehouseRes.warehouses || [];
      setWarehouses(loadedWarehouses);
      if (warehouseRes.role) {
        setUserRole(warehouseRes.role);
      }
      if (stockResult.status === 'fulfilled') {
        setStockOverview(stockResult.value);
        setStockOverviewError(null);
      } else {
        setStockOverview(null);
        setStockOverviewError(
          stockResult.reason instanceof Error ? stockResult.reason.message : t.auth.genericError
        );
      }
      setIsLoading(false);
    } catch (err) {
      if (loadRequestIdRef.current !== requestId) return;
      setLoadError(err instanceof Error ? err.message : t.auth.genericError);
      setIsLoading(false);
    }
  }, [navigate, t.auth.genericError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const canManageWarehouses =
    userRole.toUpperCase() === 'OWNER' || userRole.toUpperCase() === 'ADMIN';

  const validateForm = (formVals: WarehouseFormValues): WarehouseFormErrors => {
    const nextErrors: WarehouseFormErrors = {};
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
  };

  const handleChange = (field: keyof WarehouseFormValues, value: string) => {
    const updated = { ...values, [field]: value } as WarehouseFormValues;
    setValues(updated);
    setFormError(null);

    if ((field === 'name' && touchedName) || field === 'totalCapacity' || field === 'capacityUnit') {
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

  const loadFormCommodities = useCallback(
    async (warehouseId?: string) => {
      setIsLoadingCommodities(true);
      setCommoditiesLoadError(null);
      try {
        if (warehouseId) {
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
        } else {
          const activeRes = await getCommodities(undefined, { activeOnly: true });
          const activeList = (activeRes.commodities || []).filter((c) => c.isActive);
          setAvailableCommodities(activeList);
          setPreselectedInactiveCommodities([]);
          setInitialAssignedCommodityIds([]);
        }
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

  const resetForm = useCallback(() => {
    setValues({
      name: '',
      address: '',
      city: '',
      state: '',
      storageFocus: '',
      totalCapacity: '',
      capacityUnit: 'KG',
    });
    setTouchedName(false);
    setErrors({});
    setFormError(null);
    setEditingWarehouse(null);
    setConfirmSaveOpen(false);
    setAvailableCommodities([]);
    setPreselectedInactiveCommodities([]);
    setInitialAssignedCommodityIds([]);
    setSelectedCommodityIds([]);
    setCommoditiesLoadError(null);
  }, []);

  const openCreateForm = useCallback(() => {
    resetForm();
    setSuccessMessage(null);
    setPartialWarning(null);
    setShowForm(true);
    void loadFormCommodities();
  }, [loadFormCommodities, resetForm]);

  const openEditForm = useCallback((warehouse: Warehouse) => {
    setSuccessMessage(null);
    setPartialWarning(null);
    setFormError(null);
    setErrors({});
    setTouchedName(false);
    setEditingWarehouse(warehouse);
    setConfirmSaveOpen(false);
    setValues({
      name: warehouse.name || '',
      address: warehouse.address || '',
      city: warehouse.city || '',
      state: warehouse.state || '',
      storageFocus: warehouse.storageFocus || '',
      totalCapacity:
        warehouse.totalCapacityKg !== null && warehouse.totalCapacityKg !== undefined
          ? String(warehouse.totalCapacityKg)
          : '',
      capacityUnit: 'KG',
    });
    setPreselectedInactiveCommodities([]);
    setInitialAssignedCommodityIds([]);
    setSelectedCommodityIds([]);
    setShowForm(true);
    void loadFormCommodities(warehouse.id);
  }, [loadFormCommodities]);

  useEffect(() => {
    const requestedWarehouseId = location.state?.editWarehouseId;
    if (isLoading || typeof requestedWarehouseId !== 'string') return;

    const requestedWarehouse = warehouses.find((warehouse) => warehouse.id === requestedWarehouseId);
    if (requestedWarehouse) {
      openEditForm(requestedWarehouse);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [isLoading, location.pathname, location.state, navigate, openEditForm, warehouses]);

  const closeForm = useCallback(() => {
    resetForm();
    setShowForm(false);
  }, [resetForm]);

  const isEditModalOpen = showForm && editingWarehouse !== null && canManageWarehouses;

  useEffect(() => {
    if (!isEditModalOpen) return;

    const { body } = document;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting && !confirmSaveOpen) {
        closeForm();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEditModalOpen, isSubmitting, confirmSaveOpen, closeForm]);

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
    if (!canManageWarehouses) {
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

    if (!editingWarehouse) {
      setSelectedCommodityIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      return {
        status: 'created',
        message: t.warehouses.inlineCommodityCreatedSelected.replace('{name}', created.name),
        createdCommodity: created,
      };
    }

    try {
      await assignWarehouseCommodities(editingWarehouse.id, [created.id]);
      await syncWarehouseAssignmentsFromBackend(editingWarehouse.id);
      setSelectedCommodityIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      return {
        status: 'created',
        message: t.warehouses.inlineCommodityCreatedAssigned.replace('{name}', created.name),
        createdCommodity: created,
      };
    } catch {
      await syncWarehouseAssignmentsFromBackend(editingWarehouse.id);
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
    if (!editingWarehouse) {
      return {
        status: 'error',
        message: t.auth.genericError,
      };
    }

    try {
      await assignWarehouseCommodities(editingWarehouse.id, [commodity.id]);
      await syncWarehouseAssignmentsFromBackend(editingWarehouse.id);
      setSelectedCommodityIds((prev) =>
        prev.includes(commodity.id) ? prev : [...prev, commodity.id]
      );
      return {
        status: 'created',
        message: t.warehouses.inlineCommodityCreatedAssigned.replace('{name}', commodity.name),
        createdCommodity: commodity,
      };
    } catch {
      await syncWarehouseAssignmentsFromBackend(editingWarehouse.id);
      return {
        status: 'assign_failed',
        message: t.warehouses.inlineCommodityAssignFailedError.replace('{name}', commodity.name),
        createdCommodity: commodity,
      };
    }
  };

  const executeSave = async () => {
    if (isSubmitting) return;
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
      if (editingWarehouse) {
        await updateWarehouse(editingWarehouse.id, payload);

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
            await assignWarehouseCommodities(editingWarehouse.id, toAdd);
          } catch {
            hasAssignmentFailure = true;
          }
        }

        if (toRemove.length > 0) {
          const removeResults = await Promise.allSettled(
            toRemove.map((cid) => removeWarehouseCommodity(editingWarehouse.id, cid))
          );
          if (removeResults.some((r) => r.status === 'rejected')) {
            hasAssignmentFailure = true;
          }
        }

        if (hasAssignmentFailure) {
          await loadData();
          await loadFormCommodities(editingWarehouse.id);
          setFormError(t.warehouses.updatePartialAssignmentError);
          return;
        }

        setSuccessMessage(t.warehouses.updateSuccess);
        closeForm();
        await loadData();
      } else {
        const createdWarehouse = await createWarehouse(payload);
        const activeIdSet = new Set(
          availableCommodities.filter((c) => c.isActive).map((c) => c.id)
        );
        const toAssign = selectedCommodityIds.filter((id) => activeIdSet.has(id));

        if (toAssign.length > 0 && createdWarehouse?.id) {
          try {
            await assignWarehouseCommodities(createdWarehouse.id, toAssign);
            setSuccessMessage(t.warehouses.createSuccess);
          } catch (assignErr) {
            const detail = assignErr instanceof Error ? assignErr.message : '';
            const baseMsg = t.warehouses.createPartialAssignmentError.replace(
              '{name}',
              createdWarehouse.name || payload.name
            );
            setPartialWarning(detail ? `${baseMsg} (${detail})` : baseMsg);
          }
        } else {
          setSuccessMessage(t.warehouses.createSuccess);
        }

        closeForm();
        await loadData();
      }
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setTouchedName(true);
    setFormError(null);
    setSuccessMessage(null);

    const validationErrors = validateForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    if (editingWarehouse) {
      setConfirmSaveOpen(true);
      return;
    }

    await executeSave();
  };

  const totalCount = warehouses.length;
  const activeCount = useMemo(
    () => warehouses.filter((w) => (w.status || '').toUpperCase() === 'ACTIVE').length,
    [warehouses]
  );
  const stockByWarehouseId = useMemo(
    () => new Map((stockOverview?.warehouseSummary || []).map((warehouse) => [warehouse.id, warehouse])),
    [stockOverview]
  );

  const headerIcon = useMemo(
    () => <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />,
    []
  );

  const isCreateFormOpen = showForm && !editingWarehouse;

  const headerActions = useMemo(
    () => (
      <div className="flex flex-wrap items-center gap-3">
        {!isLoading && (
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className="px-2.5 py-1 rounded-full bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] text-[#202B36] dark:text-[#F3F4F6]">
              {t.warehouses.totalLabel}: {totalCount}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
              {t.warehouses.activeLabel}: {activeCount}
            </span>
          </div>
        )}

        {canManageWarehouses && !loadError && (
          <button
            type="button"
            onClick={() => {
              if (isCreateFormOpen) {
                closeForm();
              } else {
                openCreateForm();
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40"
          >
            {isCreateFormOpen ? (
              <>
                <X className="w-4 h-4" />
                <span>{t.warehouses.cancelButton}</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>{t.warehouses.addWarehouse}</span>
              </>
            )}
          </button>
        )}
      </div>
    ),
    [
      activeCount,
      canManageWarehouses,
      closeForm,
      isCreateFormOpen,
      isLoading,
      loadError,
      openCreateForm,
      t.warehouses.activeLabel,
      t.warehouses.addWarehouse,
      t.warehouses.cancelButton,
      t.warehouses.totalLabel,
      totalCount,
    ]
  );

  const renderWarehouseFormBody = () => (
    <>
      {/* Read-only code badge (when editing) or auto-code notice (when creating) */}
      {editingWarehouse ? (
        <div className="mb-5 p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2]">
            {t.warehouses.codeInputLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] text-xs font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
            <Hash className="w-3.5 h-3.5" />
            <span>{editingWarehouse.warehouseCode}</span>
          </span>
        </div>
      ) : (
        <div className="mb-5 p-3.5 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 flex items-center gap-2.5">
          <Info className="w-4 h-4 text-[#258DB1] shrink-0" />
          <span>{t.warehouses.autoCodeNotice}</span>
        </div>
      )}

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
            id="warehouse-name-input"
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
            id="warehouse-storage-focus-input"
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
          id="warehouse-address-input"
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
            id="warehouse-city-input"
            label={t.warehouses.cityLabel}
            type="text"
            value={values.city}
            disabled={isSubmitting}
            placeholder={t.warehouses.cityPlaceholder}
            onChange={(e) => handleChange('city', e.target.value)}
          />

          <FormInput
            id="warehouse-state-input"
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
              id="warehouse-capacity-input"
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
              htmlFor="warehouse-capacity-unit"
              className="block text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2]"
            >
              {t.warehouses.capacityUnitLabel}
            </label>
            <FloatingSelect
              id="warehouse-capacity-unit"
              ariaLabel={t.warehouses.capacityUnitLabel}
              value={values.capacityUnit}
              disabled={isSubmitting}
              onChange={(nextValue) => handleChange('capacityUnit', nextValue)}
              options={[
                { value: 'KG', label: 'KG' },
                { value: 'QUINTAL', label: 'QUINTAL' },
                { value: 'METRIC_TONNE', label: 'METRIC_TONNE' },
              ]}
              triggerClassName="h-[46px] dark:bg-[#182334]"
            />
          </div>
        </div>
        <p className="text-[11px] text-[#64748B] dark:text-[#AAB5C2] -mt-2">
          {t.warehouses.capacityHelp}
        </p>

        <CommodityMultiSelect
          availableCommodities={availableCommodities}
          preselectedInactiveCommodities={preselectedInactiveCommodities}
          selectedIds={selectedCommodityIds}
          onChange={setSelectedCommodityIds}
          isLoading={isLoadingCommodities}
          error={commoditiesLoadError}
          onRetry={() => void loadFormCommodities(editingWarehouse?.id)}
          disabled={isSubmitting}
          onNavigateToCatalogue={() => navigate(ROUTES.OWNER.COMMODITIES)}
          canCreateInline={canManageWarehouses}
          onCreateInlineCommodity={handleCreateInlineCommodity}
          onRetryInlineAssignment={
            editingWarehouse ? handleRetryInlineAssignment : undefined
          }
        />

        <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={closeForm}
            className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#182334] text-[#202B36] dark:text-[#F3F4F6] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#1F2937] transition-colors disabled:opacity-50"
          >
            {t.warehouses.cancelButton}
          </button>
          <button
            type="submit"
            disabled={isSubmitting || (editingWarehouse !== null && isLoadingCommodities)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed group"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {editingWarehouse ? t.warehouses.savingChanges : t.warehouses.submitting}
                </span>
              </>
            ) : (
              <>
                <span>
                  {editingWarehouse ? t.warehouses.saveChanges : t.warehouses.submitButton}
                </span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </>
            )}
          </button>
        </div>
      </form>
    </>
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role || userRole}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={t.warehouses.pageTitle}
          subtitle={t.warehouses.pageSubtitle}
          actions={headerActions}
        />

        {/* Success Alert */}
        {successMessage && (
          <div
            className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
            role="status"
          >
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold">{successMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-emerald-700 dark:text-emerald-300 hover:opacity-75"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Partial Assignment Warning Alert */}
        {partialWarning && (
          <div
            className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-start justify-between gap-3"
            role="alert"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span className="font-semibold">{partialWarning}</span>
            </div>
            <button
              type="button"
              onClick={() => setPartialWarning(null)}
              className="text-amber-700 dark:text-amber-300 hover:opacity-75 shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Load Error Alert */}
        {loadError && (
          <div
            className="p-4 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300 flex items-start gap-3"
            role="alert"
          >
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
        )}

        {stockOverviewError && !isLoading && (
          <div
            className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-800 dark:text-amber-200 flex items-start gap-3"
            role="alert"
          >
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              {t.warehouses.stockOverviewError} {stockOverviewError}
            </span>
          </div>
        )}

        {/* Inline Create Warehouse Form */}
        {isCreateFormOpen && canManageWarehouses && (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {t.warehouses.formTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.warehouses.formSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]"
                aria-label={t.warehouses.cancelButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {renderWarehouseFormBody()}
          </div>
        )}

        {/* Warehouse List / Loading / Empty State */}
        {isLoading ? (
          <WarehouseCardsSkeleton count={4} columns="single" />
        ) : warehouses.length === 0 ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 flex items-center justify-center text-[#15548A] dark:text-[#38BDF8]">
              <WarehouseIcon className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.warehouses.emptyTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#AAB5C2]">
                {t.warehouses.emptyDesc}
              </p>
            </div>
            {canManageWarehouses && !showForm && (
              <button
                type="button"
                onClick={openCreateForm}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>{t.warehouses.addWarehouse}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {warehouses.map((warehouse) => {
              const locationParts = [warehouse.city, warehouse.state].filter(Boolean);
              const locationText =
                locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;
              const assignedEmployeeCount =
                warehouse.assignedEmployeeCount ?? warehouse.assignedEmployees?.length ?? 0;
              const assignedCommodityCount = warehouse.assignedCommodityCount ?? 0;
              const isActive = (warehouse.status || '').toUpperCase() === 'ACTIVE';
              const stockSummary = stockByWarehouseId.get(warehouse.id);
              const stockedCommodities = (stockSummary?.commodities || [])
                .filter((commodity) => commodity.availableQuantityKg > 0)
                .sort(
                  (a, b) =>
                    b.availableQuantityKg - a.availableQuantityKg || a.name.localeCompare(b.name)
                );
              const maxQuantityKg = stockedCommodities[0]?.availableQuantityKg || 0;
              const stockedCommoditiesLabel =
                stockedCommodities.length > 0
                  ? stockedCommodities.map((commodity) => commodity.name).join(', ')
                  : warehouse.storageFocus || t.warehouses.generalStorage;

              return (
                <article
                  key={warehouse.id}
                  className="group relative h-full overflow-hidden rounded-2xl border border-[#D7DEE7] bg-white shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-[#15548A]/45 hover:shadow-sm dark:border-[#4B5563] dark:bg-[#1F2937] dark:hover:border-[#38BDF8]/45"
                >
                  <Link
                    to={`${ROUTES.OWNER.WAREHOUSES}/${encodeURIComponent(warehouse.id)}`}
                    aria-label={`${t.warehouses.viewDetails}: ${warehouse.name}`}
                    className="flex h-full min-w-0 cursor-pointer flex-col gap-4 p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#258DB1] sm:p-5"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-2 pr-12">
                      <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words text-base font-bold text-[#202B36] transition-colors group-hover:text-[#15548A] dark:text-[#F3F4F6] dark:group-hover:text-[#38BDF8] sm:text-lg">
                            {warehouse.name}
                          </h3>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E5E9EF] bg-[#F7F8F7] px-2 py-1 text-[11px] font-mono font-bold text-[#15548A] dark:border-[#374151] dark:bg-[#182334] dark:text-[#38BDF8]">
                            <Hash className="h-3 w-3" />
                            {warehouse.warehouseCode}
                          </span>
                        </div>
                        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#258DB1]" />
                            <span className="break-words">{locationText}</span>
                          </span>
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
                            <Package className="h-3.5 w-3.5 shrink-0 text-[#258DB1]" />
                            <span className="break-words">{stockedCommoditiesLabel}</span>
                          </span>
                        </div>
                      </div>
                      <span
                        className={`mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold ${
                          isActive
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isActive ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                        {isActive ? t.warehouses.statusActive : t.warehouses.statusInactive}
                      </span>
                    </div>

                    <div className="grid gap-4 md:grid-cols-[minmax(0,1.85fr)_minmax(13rem,1fr)] md:items-start">
                      <section
                        aria-label={t.warehouses.stockDistributionLabel}
                        className="hidden min-w-0 rounded-xl border border-[#E5E9EF] bg-[#FAFBFC] px-3 py-3 dark:border-[#374151] dark:bg-[#182334]/70 md:block"
                      >
                        <h4 className="mb-3 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                          {t.warehouses.stockDistributionLabel}
                        </h4>
                        {stockOverviewError || !stockSummary ? (
                          <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            {t.warehouses.stockOverviewError}
                          </p>
                        ) : stockedCommodities.length === 0 ? (
                          <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            {t.warehouses.noCurrentStock}
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {stockedCommodities.map((commodity) => {
                              const barWidth =
                                maxQuantityKg > 0
                                  ? (commodity.availableQuantityKg / maxQuantityKg) * 100
                                  : 0;
                              const levelColors = getStockLevelColors(barWidth, isDark);
                              return (
                                <div key={commodity.commodityId} className="min-w-0">
                                  <div className="mb-1 flex min-w-0 items-baseline justify-between gap-3 text-xs">
                                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#202B36] dark:text-[#F3F4F6]">
                                      <span
                                        className="h-2 w-2 shrink-0 rounded-full"
                                        style={{ backgroundImage: levelColors.cssGradient }}
                                        aria-hidden="true"
                                      />
                                      <span className="min-w-0 break-words">{commodity.name}</span>
                                    </span>
                                    <span
                                      className="shrink-0 font-bold tabular-nums"
                                      style={{ color: levelColors.accent }}
                                    >
                                      {formatStockTonnes(commodity.availableQuantityKg)}
                                    </span>
                                  </div>
                                  <div
                                    className="h-1.5 overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#374151]"
                                    role="presentation"
                                  >
                                    <div
                                      className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
                                      style={{
                                        width: `${Math.max(1, barWidth)}%`,
                                        backgroundImage: levelColors.cssGradient,
                                      }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>

                      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-1">
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2.5 dark:border-[#374151] dark:bg-[#182334]">
                          <span className="flex min-w-0 items-center gap-2 text-[11px] font-semibold leading-4 text-[#64748B] dark:text-[#AAB5C2] sm:text-xs">
                            <Users className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#38BDF8]" />
                            <span>{t.warehouses.assignedEmployeesLabel}</span>
                          </span>
                          <span className="shrink-0 text-base font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                            {assignedEmployeeCount}
                          </span>
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2.5 dark:border-[#374151] dark:bg-[#182334]">
                          <span className="flex min-w-0 items-center gap-2 text-[11px] font-semibold leading-4 text-[#64748B] dark:text-[#AAB5C2] sm:text-xs">
                            <Package className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#38BDF8]" />
                            <span>{t.warehouses.assignedCommoditiesLabel}</span>
                          </span>
                          <span className="shrink-0 text-base font-extrabold tabular-nums text-[#202B36] dark:text-[#F3F4F6]">
                            {assignedCommodityCount}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-2 border-t border-[#E5E9EF]/80 pt-3 text-xs font-bold text-[#15548A] transition-colors group-hover:text-[#258DB1] dark:border-[#374151]/80 dark:text-[#38BDF8] dark:group-hover:text-sky-300">
                      <span>{t.warehouses.viewDetails}</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
                    </span>
                  </Link>

                  {canManageWarehouses && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        openEditForm(warehouse);
                      }}
                      aria-label={`${t.warehouses.editWarehouse} ${warehouse.name}`}
                      title={t.warehouses.editWarehouse}
                      className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E5E9EF] bg-white/95 text-[#202B36] shadow-xs transition-colors hover:border-[#15548A] hover:text-[#15548A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#258DB1] dark:border-[#374151] dark:bg-[#1F2937]/95 dark:text-[#F3F4F6] dark:hover:border-[#38BDF8] dark:hover:text-[#38BDF8]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Centered Floating Edit Warehouse Container (All Screen Sizes) */}
      {isEditModalOpen &&
        editingWarehouse &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain"
            onClick={() => {
              if (!isSubmitting && !confirmSaveOpen) closeForm();
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-warehouse-modal-title"
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#475569] dark:bg-[#1F2937] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#38BDF8]/15"
            >
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#374151] sm:px-6">
                <div className="min-w-0">
                  <div className="mb-1.5 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
                  <h2
                    id="edit-warehouse-modal-title"
                    className="text-lg font-extrabold tracking-tight text-[#202B36] dark:text-[#F3F4F6] sm:text-xl"
                  >
                    {t.warehouses.editFormTitle}
                  </h2>
                  <p className="mt-1 text-xs text-[#64748B] dark:text-[#AAB5C2] sm:text-sm">
                    {t.warehouses.editFormSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={closeForm}
                  aria-label={t.warehouses.cancelButton}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 dark:border-[#374151] dark:bg-[#182334] dark:text-[#AAB5C2] dark:hover:bg-[#374151] dark:hover:text-[#F3F4F6] dark:focus:ring-[#38BDF8]/30"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="dashboard-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6">
                {renderWarehouseFormBody()}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Save Changes Confirmation Floating Dialog (All Screen Sizes) */}
      <ConfirmDialog
        isOpen={Boolean(editingWarehouse && confirmSaveOpen)}
        title={t.warehouses.saveConfirmTitle}
        detail={
          editingWarehouse ? (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151]">
                  {editingWarehouse.warehouseCode}
                </span>
                <span>{values.name.trim() || editingWarehouse.name}</span>
              </div>
              <div className="text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">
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
          ) : undefined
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
    </WorkspaceLayout>
  );
};
