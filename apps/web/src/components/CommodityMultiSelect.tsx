import React, { useMemo, useState } from 'react';
import {
  Search,
  X,
  Check,
  Loader2,
  AlertTriangle,
  Package,
  ArrowRight,
  RotateCcw,
  RefreshCw,
  Plus,
  CheckCircle2,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { BusinessCommodity } from '../lib/api';

export interface PreselectedInactiveCommodity {
  id: string;
  name: string;
}

export interface InlineCreateCommodityResult {
  status: 'created' | 'duplicate' | 'assign_failed' | 'error';
  message: string;
  createdCommodity?: BusinessCommodity;
}

interface CommodityMultiSelectProps {
  availableCommodities: BusinessCommodity[];
  preselectedInactiveCommodities?: PreselectedInactiveCommodity[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void | Promise<unknown>;
  disabled?: boolean;
  onNavigateToCatalogue?: () => void;
  canCreateInline?: boolean;
  onCreateInlineCommodity?: (name: string) => Promise<InlineCreateCommodityResult>;
  onRetryInlineAssignment?: (commodity: BusinessCommodity) => Promise<InlineCreateCommodityResult>;
}

export const CommodityMultiSelect: React.FC<CommodityMultiSelectProps> = ({
  availableCommodities,
  preselectedInactiveCommodities = [],
  selectedIds,
  onChange,
  isLoading = false,
  error = null,
  onRetry,
  disabled = false,
  onNavigateToCatalogue,
  canCreateInline = false,
  onCreateInlineCommodity,
  onRetryInlineAssignment,
}) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [showInlineCreate, setShowInlineCreate] = useState(false);
  const [inlineName, setInlineName] = useState('');
  const [isCreatingInline, setIsCreatingInline] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [inlineSuccess, setInlineSuccess] = useState<string | null>(null);
  const [failedAssignCommodity, setFailedAssignCommodity] = useState<{
    commodity: BusinessCommodity;
    message: string;
  } | null>(null);
  const [isRetryingAssign, setIsRetryingAssign] = useState(false);
  const [isRetryingLoad, setIsRetryingLoad] = useState(false);

  const handleRetryLoad = async () => {
    if (!onRetry || disabled || isRetryingLoad) return;
    setIsRetryingLoad(true);
    try {
      await onRetry();
    } finally {
      setIsRetryingLoad(false);
    }
  };

  // Only active commodities can be newly selected
  const activeCommodities = useMemo(
    () => availableCommodities.filter((c) => c.isActive),
    [availableCommodities]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const commodityNameMap = useMemo(() => {
    const map = new Map<string, { name: string; isActive: boolean }>();
    for (const c of activeCommodities) {
      map.set(c.id, { name: c.name, isActive: true });
    }
    for (const c of preselectedInactiveCommodities) {
      if (!map.has(c.id)) {
        map.set(c.id, { name: c.name, isActive: false });
      }
    }
    return map;
  }, [activeCommodities, preselectedInactiveCommodities]);

  const filteredActiveCommodities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeCommodities;
    return activeCommodities.filter((c) => c.name.toLowerCase().includes(q));
  }, [activeCommodities, searchQuery]);

  const filteredInactivePreselected = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return preselectedInactiveCommodities.filter((c) => {
      if (activeCommodities.some((ac) => ac.id === c.id)) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q);
    });
  }, [preselectedInactiveCommodities, activeCommodities, searchQuery]);

  const toggleCommodity = (commodityId: string, isActive: boolean) => {
    if (disabled) return;
    const isCurrentlySelected = selectedSet.has(commodityId);
    // Inactive commodities can only be deselected, never newly selected
    if (!isCurrentlySelected && !isActive) return;

    if (isCurrentlySelected) {
      onChange(selectedIds.filter((id) => id !== commodityId));
    } else {
      onChange([...selectedIds, commodityId]);
    }
  };

  const removeSelection = (commodityId: string) => {
    if (disabled) return;
    onChange(selectedIds.filter((id) => id !== commodityId));
  };

  const openInlineCreate = () => {
    if (disabled || isCreatingInline) return;
    setInlineError(null);
    setInlineSuccess(null);
    setFailedAssignCommodity(null);
    setInlineName('');
    setShowInlineCreate(true);
  };

  const closeInlineCreate = () => {
    if (isCreatingInline) return;
    setShowInlineCreate(false);
    setInlineName('');
    setInlineError(null);
  };

  const handleInlineCreateSubmit = async () => {
    if (!onCreateInlineCommodity || disabled || isCreatingInline) return;
    const trimmed = inlineName.trim();
    if (!trimmed) {
      setInlineError(t.validation.commodityNameRequired);
      return;
    }

    setInlineError(null);
    setInlineSuccess(null);
    setFailedAssignCommodity(null);
    setIsCreatingInline(true);

    try {
      const result = await onCreateInlineCommodity(trimmed);
      if (result.status === 'created') {
        setShowInlineCreate(false);
        setInlineName('');
        setInlineSuccess(result.message);
      } else if (result.status === 'assign_failed' && result.createdCommodity) {
        setShowInlineCreate(false);
        setInlineName('');
        setFailedAssignCommodity({
          commodity: result.createdCommodity,
          message: result.message,
        });
      } else {
        setInlineError(result.message);
      }
    } finally {
      setIsCreatingInline(false);
    }
  };

  const handleRetryAssignment = async () => {
    if (!onRetryInlineAssignment || !failedAssignCommodity || disabled || isRetryingAssign) {
      return;
    }
    setIsRetryingAssign(true);
    try {
      const result = await onRetryInlineAssignment(failedAssignCommodity.commodity);
      if (result.status === 'created') {
        setFailedAssignCommodity(null);
        setInlineSuccess(result.message);
      } else {
        setFailedAssignCommodity({
          commodity: failedAssignCommodity.commodity,
          message: result.message,
        });
      }
    } finally {
      setIsRetryingAssign(false);
    }
  };

  const selectedCountLabel = t.warehouses.selectedCommoditiesCount.replace(
    '{count}',
    String(selectedIds.length)
  );

  const hasAnyCommodities =
    activeCommodities.length > 0 || preselectedInactiveCommodities.length > 0;

  return (
    <div className="pt-2 border-t border-[#E5E9EF] dark:border-[#2A2F38] space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] flex items-center gap-2">
            <Package className="w-4 h-4 text-[#15548A] dark:text-[#E5E7EB]" />
            <span>{t.warehouses.assignCommoditiesTitle}</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9CA3AF]">
            {t.warehouses.assignCommoditiesDesc}
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          {canCreateInline && onCreateInlineCommodity && !showInlineCreate && (
            <button
              type="button"
              disabled={disabled || isLoading}
              onClick={openInlineCreate}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#15548A]/30 dark:border-[#4B5563]/40 bg-[#15548A]/5 dark:bg-[#4B5563]/10 text-[#15548A] dark:text-[#E5E7EB] hover:bg-[#15548A]/10 dark:hover:bg-[#4B5563]/20 text-[11px] font-semibold transition-colors disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.warehouses.createNewCommodityBtn.replace(/^\+\s*/, '')}</span>
            </button>
          )}
          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
            {selectedCountLabel}
          </span>
        </div>
      </div>

      {/* Inline Commodity Creation Panel */}
      {showInlineCreate && canCreateInline && onCreateInlineCommodity && (
        <div className="p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#15548A]/25 dark:border-[#4B5563]/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="inline-commodity-name-input"
              className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]"
            >
              {t.warehouses.inlineCommodityNameLabel}
            </label>
            <button
              type="button"
              disabled={isCreatingInline}
              onClick={closeInlineCreate}
              className="p-1 rounded-md text-[#64748B] dark:text-[#9CA3AF] hover:bg-white dark:hover:bg-[#222730] disabled:opacity-50"
              aria-label={t.warehouses.cancelButton}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {inlineError && (
            <div
              className="p-2.5 rounded-lg bg-red-50/90 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
              role="alert"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-red-500 shrink-0 mt-0.5" />
              <span>{inlineError}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="inline-commodity-name-input"
              type="text"
              value={inlineName}
              disabled={disabled || isCreatingInline}
              placeholder={t.warehouses.inlineCommodityNamePlaceholder}
              onChange={(e) => {
                setInlineName(e.target.value);
                if (inlineError) setInlineError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleInlineCreateSubmit();
                }
              }}
              className="flex-1 px-3 py-2 rounded-lg border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-xs sm:text-sm text-[#202B36] dark:text-[#ECEEF2] placeholder-[#64748B] dark:placeholder-[#AAB5C2] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 dark:focus:ring-[#38BDF8]/40"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={disabled || isCreatingInline}
                onClick={closeInlineCreate}
                className="px-3 py-2 rounded-lg border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-[#202B36] dark:text-[#ECEEF2] text-xs font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] disabled:opacity-50"
              >
                {t.warehouses.cancelButton}
              </button>
              <button
                type="button"
                disabled={disabled || isCreatingInline}
                onClick={() => void handleInlineCreateSubmit()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white text-xs font-semibold disabled:opacity-60"
              >
                {isCreatingInline ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t.warehouses.creatingInlineCommodity}</span>
                  </>
                ) : (
                  <span>{t.warehouses.createAndAssignBtn}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inline Success Feedback */}
      {inlineSuccess && (
        <div
          className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2"
          role="status"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium">{inlineSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setInlineSuccess(null)}
            className="text-emerald-700 dark:text-emerald-300 hover:opacity-75"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Partial Assignment Failure Feedback with Retry */}
      {failedAssignCommodity && (
        <div
          className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          role="alert"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>{failedAssignCommodity.message}</span>
          </div>
          {onRetryInlineAssignment && (
            <button
              type="button"
              disabled={disabled || isRetryingAssign}
              onClick={() => void handleRetryAssignment()}
              className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#181B20] border border-amber-300 dark:border-amber-700 font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-950/60 shrink-0 disabled:opacity-50"
            >
              {isRetryingAssign ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>
                {isRetryingAssign ? t.workspace.retryingButton : t.warehouses.retryAssignmentBtn}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Selected Commodity Chips */}
      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38]">
          {selectedIds.map((id) => {
            const info = commodityNameMap.get(id);
            const displayName = info?.name || id;
            const isInactive = info ? !info.isActive : false;

            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-white dark:bg-[#181B20] border border-[#15548A]/25 dark:border-[#4B5563]/30 text-xs font-semibold text-[#202B36] dark:text-[#ECEEF2] shadow-2xs"
              >
                <span>{displayName}</span>
                {isInactive && (
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {t.warehouses.inactiveCommodityTag}
                  </span>
                )}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeSelection(id)}
                  aria-label={t.warehouses.removeSelectedCommodity.replace(
                    '{name}',
                    displayName
                  )}
                  className="p-0.5 rounded-md text-[#64748B] dark:text-[#9CA3AF] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs italic text-[#64748B] dark:text-[#9CA3AF]">
          {t.warehouses.noCommoditiesSelected}
        </p>
      )}

      {/* Loading / Error / Empty / Searchable Multi-Select List */}
      {isLoading ? (
        <div className="p-6 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] flex items-center justify-center gap-2.5 text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
          <Loader2 className="w-4 h-4 animate-spin text-[#15548A] dark:text-[#E5E7EB]" />
          <span>{t.warehouses.loadingCommodities}</span>
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50/80 dark:bg-red-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            <span>{error || t.warehouses.loadCommoditiesError}</span>
          </div>
          {onRetry && (
            <button
              type="button"
              disabled={disabled || isRetryingLoad}
              onClick={() => void handleRetryLoad()}
              className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#181B20] border border-red-200 dark:border-red-800 font-semibold hover:bg-red-50 dark:hover:bg-red-950/60 transition-colors shrink-0 disabled:opacity-60"
            >
              {isRetryingLoad ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>
                {isRetryingLoad ? t.workspace.retryingButton : t.warehouses.retryLoadCommodities}
              </span>
            </button>
          )}
        </div>
      ) : !hasAnyCommodities ? (
        <div className="p-5 rounded-xl border border-dashed border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] text-center space-y-2">
          <p className="text-xs font-bold text-[#202B36] dark:text-[#ECEEF2]">
            {t.warehouses.emptyCatalogueTitle}
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] max-w-md mx-auto">
            {t.warehouses.emptyCatalogueDesc}
          </p>
          {onNavigateToCatalogue && (
            <button
              type="button"
              disabled={disabled}
              onClick={onNavigateToCatalogue}
              className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white text-xs font-semibold transition-colors"
            >
              <span>{t.warehouses.goToCommodityCatalogue}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] overflow-hidden">
          {/* Search Input */}
          <div className="relative border-b border-[#E5E9EF] dark:border-[#2A2F38]">
            <Search className="w-4 h-4 text-[#64748B] dark:text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              disabled={disabled}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.warehouses.commoditySearchPlaceholder}
              className="w-full pl-9 pr-8 py-2.5 text-xs sm:text-sm bg-transparent text-[#202B36] dark:text-[#ECEEF2] placeholder-[#64748B] dark:placeholder-[#AAB5C2] focus:outline-hidden"
            />
            {searchQuery && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2]"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Options List */}
          <div className="max-h-52 overflow-y-auto divide-y divide-[#E5E9EF]/60 dark:divide-[#2A2F38]/60">
            {filteredActiveCommodities.length === 0 &&
            filteredInactivePreselected.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#64748B] dark:text-[#9CA3AF]">
                {t.warehouses.noMatchingCommodities}
              </div>
            ) : (
              <>
                {filteredActiveCommodities.map((commodity) => {
                  const isChecked = selectedSet.has(commodity.id);
                  return (
                    <button
                      key={commodity.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleCommodity(commodity.id, true)}
                      role="checkbox"
                      aria-checked={isChecked}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-xs sm:text-sm transition-colors disabled:opacity-50 ${
                        isChecked
                          ? 'bg-[#15548A]/5 dark:bg-[#4B5563]/10 text-[#202B36] dark:text-[#ECEEF2] font-semibold'
                          : 'hover:bg-[#F7F8F7] dark:hover:bg-[#222730] text-[#202B36] dark:text-[#ECEEF2]'
                      }`}
                    >
                      <span className="truncate">{commodity.name}</span>
                      <span
                        className={`w-4.5 h-4.5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                          isChecked
                            ? 'bg-[#15548A] dark:bg-[#2C313A] border-[#15548A] dark:border-[#4B5563] text-white'
                            : 'border-[#CBD5E1] dark:border-[#323843] bg-white dark:bg-[#181B20]'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}

                {filteredInactivePreselected.map((commodity) => {
                  const isChecked = selectedSet.has(commodity.id);
                  return (
                    <button
                      key={commodity.id}
                      type="button"
                      disabled={disabled || !isChecked}
                      onClick={() => toggleCommodity(commodity.id, false)}
                      role="checkbox"
                      aria-checked={isChecked}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left text-xs sm:text-sm transition-colors ${
                        isChecked
                          ? 'bg-slate-50 dark:bg-slate-800/60 text-[#202B36] dark:text-[#ECEEF2] font-semibold'
                          : 'opacity-50 cursor-not-allowed text-[#64748B] dark:text-[#9CA3AF]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="truncate">{commodity.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                          {t.warehouses.inactiveCommodityTag}
                        </span>
                      </span>
                      <span
                        className={`w-4.5 h-4.5 rounded flex items-center justify-center border shrink-0 ${
                          isChecked
                            ? 'bg-slate-500 border-slate-500 text-white'
                            : 'border-[#CBD5E1] dark:border-[#323843] bg-white dark:bg-[#181B20]'
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
