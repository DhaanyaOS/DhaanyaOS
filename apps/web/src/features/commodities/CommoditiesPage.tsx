import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package,
  Plus,
  Search,
  X,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Power,
  Calendar,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { FormInput } from '../../components/FormInput';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import {
  getCurrentBusiness,
  getCommodities,
  createCommodity,
  updateCommodity,
  BusinessData,
  BusinessCommodity,
} from '../../lib/api';

export const CommoditiesPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>([]);
  const [summaryCounts, setSummaryCounts] = useState({ total: 0, active: 0, inactive: 0 });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Add / Edit modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingCommodity, setEditingCommodity] = useState<BusinessCommodity | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [formServerError, setFormServerError] = useState<string | null>(null);
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);

  // Deactivate confirmation & status toggle state
  const [confirmDeactivateTarget, setConfirmDeactivateTarget] =
    useState<BusinessCommodity | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const fetchCatalogue = useCallback(
    async (searchTerm: string, isInitialLoad = false) => {
      if (!user?.id) return;

      if (isInitialLoad) {
        setIsLoading(true);
      } else {
        setIsSearching(true);
      }
      setLoadError(null);

      try {
        const businessRes = await getCurrentBusiness();
        if (!businessRes?.hasBusiness || !businessRes.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }

        const role = (businessRes.business.role || '').toUpperCase();
        if (role === 'EMPLOYEE' || (role !== 'OWNER' && role !== 'ADMIN')) {
          navigate(getRoleHomeRoute(role), { replace: true });
          return;
        }

        setBusiness(businessRes.business);

        const res = await getCommodities(searchTerm);
        const list = res.commodities || [];
        setCommodities(list);

        if (!searchTerm) {
          const active = list.filter((c) => c.isActive).length;
          setSummaryCounts({
            total: list.length,
            active,
            inactive: list.length - active,
          });
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : t.auth.genericError);
      } finally {
        setIsLoading(false);
        setIsSearching(false);
      }
    },
    [navigate, t.auth.genericError, user?.id]
  );

  // Initial load & search updates
  useEffect(() => {
    fetchCatalogue(debouncedSearch, commodities.length === 0 && !debouncedSearch && isLoading);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, user?.id]);

  const refreshFullCountsAndList = async () => {
    await fetchCatalogue(debouncedSearch, false);
    if (debouncedSearch) {
      // Keep summary counts in sync even when a search filter is active
      try {
        const full = await getCommodities('');
        const fullList = full.commodities || [];
        const active = fullList.filter((c) => c.isActive).length;
        setSummaryCounts({
          total: fullList.length,
          active,
          inactive: fullList.length - active,
        });
      } catch {
        // Ignore background summary refresh error
      }
    }
  };

  const openAddModal = () => {
    setEditingCommodity(null);
    setNameInput('');
    setNameTouched(false);
    setNameError(undefined);
    setFormServerError(null);
    setSuccessMessage(null);
    setFormModalOpen(true);
  };

  const openEditModal = (commodity: BusinessCommodity) => {
    setEditingCommodity(commodity);
    setNameInput(commodity.name);
    setNameTouched(false);
    setNameError(undefined);
    setFormServerError(null);
    setSuccessMessage(null);
    setFormModalOpen(true);
  };

  const closeFormModal = () => {
    if (isSubmittingForm) return;
    setFormModalOpen(false);
    setEditingCommodity(null);
    setFormServerError(null);
  };

  const validateName = (raw: string): string | undefined => {
    if (!raw.trim()) {
      return t.validation.commodityNameRequired;
    }
    return undefined;
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingForm) return;

    setNameTouched(true);
    setFormServerError(null);

    const trimmed = nameInput.trim();
    const err = validateName(trimmed);
    setNameError(err);
    if (err) return;

    setIsSubmittingForm(true);

    try {
      if (editingCommodity) {
        await updateCommodity(editingCommodity.id, { name: trimmed });
        setSuccessMessage(t.commodities.updateSuccess);
      } else {
        await createCommodity(trimmed);
        setSuccessMessage(t.commodities.createSuccess);
      }

      setFormModalOpen(false);
      setEditingCommodity(null);
      await refreshFullCountsAndList();
    } catch (submitErr) {
      const apiErr = submitErr as Error & { code?: string; status?: number };
      if (apiErr.status === 409 || apiErr.code === 'DUPLICATE_COMMODITY') {
        setFormServerError(t.commodities.duplicateError);
      } else {
        setFormServerError(apiErr.message || t.auth.genericError);
      }
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const handleActivate = async (commodity: BusinessCommodity) => {
    if (togglingId) return;
    setTogglingId(commodity.id);
    setLoadError(null);
    setSuccessMessage(null);

    try {
      await updateCommodity(commodity.id, { isActive: true });
      setSuccessMessage(t.commodities.activateSuccess);
      await refreshFullCountsAndList();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!confirmDeactivateTarget || togglingId) return;
    const target = confirmDeactivateTarget;
    setTogglingId(target.id);
    setLoadError(null);
    setSuccessMessage(null);

    try {
      await updateCommodity(target.id, { isActive: false });
      setConfirmDeactivateTarget(null);
      setSuccessMessage(t.commodities.deactivateSuccess);
      await refreshFullCountsAndList();
    } catch (err) {
      setConfirmDeactivateTarget(null);
      setLoadError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setTogglingId(null);
    }
  };

  const formatDate = (isoDate: string) => {
    try {
      const locale = language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN';
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
        new Date(isoDate)
      );
    } catch {
      return isoDate;
    }
  };

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-2.5">
              <Package className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />
              <span>{t.commodities.pageTitle}</span>
            </h1>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#AAB5C2]">
              {t.commodities.pageSubtitle}
            </p>
          </div>

          {!isLoading && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t.commodities.addCommodity}</span>
            </button>
          )}
        </div>

        {/* Summary Counts + Search Bar */}
        {!isLoading && (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="px-3 py-1.5 rounded-full bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] text-[#202B36] dark:text-[#F3F4F6]">
                {t.commodities.totalCount}: {summaryCounts.total}
              </span>
              <span className="px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                {t.commodities.activeCount}: {summaryCounts.active}
              </span>
              <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                {t.commodities.inactiveCount}: {summaryCounts.inactive}
              </span>
            </div>

            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-[#64748B] dark:text-[#AAB5C2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.commodities.searchPlaceholder}
                aria-label={t.commodities.searchPlaceholder}
                className="w-full pl-10 pr-9 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] text-sm text-[#202B36] dark:text-[#F3F4F6] placeholder-[#64748B]/70 dark:placeholder-[#AAB5C2]/60 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#38BDF8]/30 focus:border-[#15548A] dark:focus:border-[#38BDF8]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                  }}
                  aria-label={t.commodities.clearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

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

        {/* Error Alert */}
        {loadError && (
          <div
            className="p-4 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-3"
            role="alert"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchCatalogue(debouncedSearch, false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200 text-xs font-semibold hover:opacity-90"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t.commodities.retryButton}</span>
            </button>
          </div>
        )}

        {/* List / Loading / Empty State */}
        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.commodities.loadingList}
            </p>
          </div>
        ) : commodities.length === 0 ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 flex items-center justify-center text-[#15548A] dark:text-[#38BDF8]">
              <Package className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {debouncedSearch ? t.commodities.emptySearchTitle : t.commodities.emptyTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                {debouncedSearch ? t.commodities.emptySearchDesc : t.commodities.emptyDesc}
              </p>
            </div>
            {debouncedSearch ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-[#F7F8F7] dark:bg-[#182334] text-xs sm:text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6] hover:border-[#15548A] dark:hover:border-[#38BDF8]"
              >
                <X className="w-4 h-4" />
                <span>{t.commodities.clearSearch}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-1 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{t.commodities.addCommodity}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="relative space-y-3">
            {isSearching && (
              <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
                <span>{t.commodities.loadingList}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {commodities.map((commodity) => {
                const isToggling = togglingId === commodity.id;
                return (
                  <div
                    key={commodity.id}
                    className={`bg-white dark:bg-[#1F2937] border rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4 transition-colors duration-200 ${
                      commodity.isActive
                        ? 'border-[#E5E9EF] dark:border-[#374151]'
                        : 'border-slate-200/80 dark:border-slate-700/70 opacity-85'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            commodity.isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              commodity.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>
                            {commodity.isActive
                              ? t.commodities.statusActive
                              : t.commodities.statusInactive}
                          </span>
                        </span>

                        <h3 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6] truncate pt-0.5">
                          {commodity.name}
                        </h3>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#374151] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                        <Calendar className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                        <span>
                          {t.commodities.createdOn}: {formatDate(commodity.createdAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(commodity)}
                          disabled={isToggling}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#E5E9EF] dark:border-[#374151] bg-[#F7F8F7] dark:bg-[#182334] text-[#202B36] dark:text-[#F3F4F6] hover:border-[#15548A] dark:hover:border-[#38BDF8] hover:text-[#15548A] dark:hover:text-[#38BDF8] transition-colors disabled:opacity-50"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{t.commodities.editAction}</span>
                        </button>

                        {commodity.isActive ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeactivateTarget(commodity)}
                            disabled={isToggling}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/50 transition-colors disabled:opacity-50"
                          >
                            <Power className="w-3.5 h-3.5" />
                            <span>{t.commodities.deactivateAction}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleActivate(commodity)}
                            disabled={isToggling}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition-colors disabled:opacity-50"
                          >
                            {isToggling ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Power className="w-3.5 h-3.5" />
                            )}
                            <span>{t.commodities.activateAction}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Commodity Modal */}
      {formModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="commodity-form-modal-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-7 shadow-xl transition-colors duration-200">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                <h2
                  id="commodity-form-modal-title"
                  className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]"
                >
                  {editingCommodity
                    ? t.commodities.editModalTitle
                    : t.commodities.addModalTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {editingCommodity
                    ? t.commodities.editModalSubtitle
                    : t.commodities.addModalSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                disabled={isSubmittingForm}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] disabled:opacity-50"
                aria-label={t.commodities.cancelButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formServerError && (
              <div
                className="mb-5 p-3.5 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span className="font-semibold">{formServerError}</span>
              </div>
            )}

            <form onSubmit={handleFormSubmit} noValidate className="space-y-5">
              <FormInput
                id="commodity-name-input"
                label={t.commodities.nameLabel}
                type="text"
                value={nameInput}
                disabled={isSubmittingForm}
                placeholder={t.commodities.namePlaceholder}
                error={nameTouched ? nameError : undefined}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  setFormServerError(null);
                  if (nameTouched) {
                    setNameError(validateName(e.target.value));
                  }
                }}
                onBlur={() => {
                  setNameTouched(true);
                  setNameError(validateName(nameInput));
                }}
                leftIcon={<Package className="w-4 h-4" />}
              />

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeFormModal}
                  disabled={isSubmittingForm}
                  className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#182334] text-[#202B36] dark:text-[#F3F4F6] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#1F2937] transition-colors disabled:opacity-50"
                >
                  {t.commodities.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingForm}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmittingForm ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {editingCommodity ? t.commodities.saving : t.commodities.creating}
                      </span>
                    </>
                  ) : (
                    <span>
                      {editingCommodity
                        ? t.commodities.saveButton
                        : t.commodities.createButton}
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deactivate Confirmation Modal */}
      {confirmDeactivateTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deactivate-commodity-modal-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-7 shadow-xl space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-[#F4B51B] shrink-0">
                <Power className="w-5 h-5" />
              </div>
              <div>
                <h2
                  id="deactivate-commodity-modal-title"
                  className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]"
                >
                  {t.commodities.deactivateConfirmTitle}
                </h2>
                <p className="mt-1 text-sm font-semibold text-[#15548A] dark:text-[#38BDF8]">
                  {confirmDeactivateTarget.name}
                </p>
                <p className="mt-1.5 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                  {t.commodities.deactivateConfirmDesc}
                </p>
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeactivateTarget(null)}
                disabled={Boolean(togglingId)}
                className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#182334] text-[#202B36] dark:text-[#F3F4F6] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#1F2937] transition-colors disabled:opacity-50"
              >
                {t.commodities.cancelButton}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeactivate}
                disabled={Boolean(togglingId)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors disabled:opacity-60"
              >
                {togglingId ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t.commodities.deactivating}</span>
                  </>
                ) : (
                  <span>{t.commodities.deactivateConfirmButton}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
};
