import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Wheat,
  Plus,
  Search,
  X,
  Loader2,
  AlertTriangle,
  Pencil,
  Power,
  Calendar,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FormInput } from '../../components/FormInput';
import { FloatingModalPortal } from '../../components/FloatingModalPortal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SuccessDialog } from '../../components/SuccessDialog';
import { CommoditiesPageSkeleton } from '../../components/ShimmerSkeletons';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { useSupportView } from '../../lib/supportMode';
import {
  getCurrentBusiness,
  getCommodities,
  createCommodity,
  updateCommodity,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  BusinessData,
  BusinessCommodity,
} from '../../lib/api';

export const CommoditiesPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const { isSupportView } = useSupportView();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedCommoditiesRes = peekCachedCommodities('');
  const cachedList = cachedCommoditiesRes?.commodities || [];
  const cachedActiveCount = cachedList.filter((c) => c.isActive).length;

  const [isLoading, setIsLoading] = useState(!(cachedBusiness && cachedCommoditiesRes));
  const [isSearching, setIsSearching] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(cachedList);
  const [summaryCounts, setSummaryCounts] = useState({
    total: cachedList.length,
    active: cachedActiveCount,
    inactive: cachedList.length - cachedActiveCount,
  });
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
    async (searchTerm: string, isInitialLoad = false, silent = false) => {
      if (!user?.id) return;

      if (!silent) {
        if (isInitialLoad) {
          setIsLoading(true);
        } else if (searchTerm) {
          setIsSearching(true);
        }
        setLoadError(null);
      }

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
        setLoadError(null);

        if (!searchTerm) {
          const active = list.filter((c) => c.isActive).length;
          setSummaryCounts({
            total: list.length,
            active,
            inactive: list.length - active,
          });
        }
      } catch (err) {
        if (!silent) {
          setLoadError(err instanceof Error ? err.message : t.auth.genericError);
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
          setIsSearching(false);
        }
      }
    },
    [navigate, t.auth.genericError, user?.id]
  );

  // Initial load & search updates
  useEffect(() => {
    fetchCatalogue(debouncedSearch, commodities.length === 0 && !debouncedSearch && isLoading);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, user?.id]);

  useQueryTagSync(
    ['commodities'],
    () => fetchCatalogue(debouncedSearch, false, true),
    { enabled: Boolean(user?.id && business) }
  );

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

  const openAddModal = useCallback(() => {
    setEditingCommodity(null);
    setNameInput('');
    setNameTouched(false);
    setNameError(undefined);
    setFormServerError(null);
    setSuccessMessage(null);
    setFormModalOpen(true);
  }, []);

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

  const headerIcon = useMemo(
    () => <Wheat className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerActions = useMemo(
    () =>
      !loadError && !isSupportView ? (
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{t.commodities.addCommodity}</span>
        </button>
      ) : null,
    [isSupportView, loadError, openAddModal, t.commodities.addCommodity]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={t.commodities.pageTitle}
          subtitle={t.commodities.pageSubtitle}
          actions={headerActions}
        />

        {/* Summary Counts + Search Bar (stays mounted while catalogue loads) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="px-3 py-1.5 rounded-full bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] text-[#202B36] dark:text-[#ECEEF2]">
              {t.commodities.totalCount}: {isLoading ? '—' : summaryCounts.total}
            </span>
            <span className="px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
              {t.commodities.activeCount}: {isLoading ? '—' : summaryCounts.active}
            </span>
            <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              {t.commodities.inactiveCount}: {isLoading ? '—' : summaryCounts.inactive}
            </span>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-[#64748B] dark:text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.commodities.searchPlaceholder}
              aria-label={t.commodities.searchPlaceholder}
              className="w-full pl-10 pr-9 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-sm text-[#202B36] dark:text-[#ECEEF2] placeholder-[#64748B]/70 dark:placeholder-[#AAB5C2]/60 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#38BDF8]/30 focus:border-[#15548A] dark:focus:border-[#38BDF8]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                }}
                aria-label={t.commodities.clearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <SuccessDialog
          isOpen={Boolean(successMessage)}
          title={t.commodities.pageTitle}
          message={successMessage}
          onClose={() => setSuccessMessage(null)}
        />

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
              disabled={isRetrying}
              onClick={() => {
                setIsRetrying(true);
                void fetchCatalogue(debouncedSearch, false).finally(() => setIsRetrying(false));
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-200 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isRetrying ? t.workspace.retryingButton : t.commodities.retryButton}</span>
            </button>
          </div>
        )}

        {/* List / Loading / Empty State */}
        {isLoading ? (
          <CommoditiesPageSkeleton />
        ) : (
          <div key={debouncedSearch} className="dhaanya-page-enter">
            {commodities.length === 0 ? (
              <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#2A2F38] flex items-center justify-center text-[#15548A] dark:text-[#F4C452]">
              <Wheat className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                {debouncedSearch ? t.commodities.emptySearchTitle : t.commodities.emptyTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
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
                className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] text-xs sm:text-sm font-semibold text-[#202B36] dark:text-[#ECEEF2] hover:border-[#15548A] dark:hover:border-[#525B6B]"
              >
                <X className="w-4 h-4" />
                <span>{t.commodities.clearSearch}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-1 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{t.commodities.addCommodity}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="relative space-y-3">
            {isSearching && (
              <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#15548A] dark:text-[#E5E7EB]" />
                <span>{t.commodities.loadingList}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {commodities.map((commodity) => {
                const isToggling = togglingId === commodity.id;
                return (
                  <article
                    key={commodity.id}
                    className={`group bg-white dark:bg-[#181B20] border rounded-2xl shadow-xs flex flex-col justify-between transition-[border-color,box-shadow] duration-200 hover:border-[#15548A]/45 hover:shadow-sm dark:hover:border-[#525B6B]/45 ${
                      commodity.isActive
                        ? 'border-[#E5E9EF] dark:border-[#2A2F38]'
                        : 'border-slate-200/80 dark:border-slate-700/70 opacity-85'
                    }`}
                  >
                    <Link
                      to={`${ROUTES.OWNER.COMMODITIES}/${encodeURIComponent(commodity.id)}`}
                      aria-label={`${t.commodities.viewDetails}: ${commodity.name}`}
                      className="flex-1 p-5 pb-4 rounded-t-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#258DB1] dark:focus-visible:ring-[#525B6B]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors ${
                              commodity.isActive
                                ? 'bg-emerald-50 dark:bg-transparent text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-600/80 dark:hover:bg-emerald-500/16'
                                : 'bg-slate-100 dark:bg-transparent text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600 dark:hover:bg-slate-400/16'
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

                          <h3 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2] group-hover:text-[#15548A] dark:group-hover:text-[#F4B51B] transition-colors truncate pt-0.5">
                            {commodity.name}
                          </h3>
                        </div>
                      </div>
                    </Link>

                    <div className="px-5 pb-5 pt-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                        <Calendar className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                        <span>
                          {t.commodities.createdOn}: {formatDate(commodity.createdAt)}
                        </span>
                      </div>

                      {!isSupportView && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(commodity)}
                            disabled={isToggling}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] hover:border-[#15548A] dark:hover:border-[#525B6B] hover:text-[#15548A] dark:hover:text-white transition-colors disabled:opacity-50"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{t.commodities.editAction}</span>
                          </button>

                          {commodity.isActive ? (
                            <button
                              type="button"
                              onClick={() => setConfirmDeactivateTarget(commodity)}
                              disabled={isToggling}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-200 dark:border-amber-600/80 bg-amber-50/70 dark:bg-transparent text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/16 transition-colors disabled:opacity-50"
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span>{t.commodities.deactivateAction}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivate(commodity)}
                              disabled={isToggling}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 dark:border-emerald-600/80 bg-emerald-50 dark:bg-transparent text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/16 transition-colors disabled:opacity-50"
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
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
            )}
          </div>
        )}
      </div>

      {/* Add / Edit Commodity Modal */}
      <FloatingModalPortal
        isOpen={formModalOpen && !isSupportView}
        onClose={closeFormModal}
        disableBackdropClose={isSubmittingForm}
        ariaLabelledBy="commodity-form-modal-title"
        backdropClassName="z-50 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px]"
        panelClassName="w-full max-w-md bg-white dark:bg-[#181B20] border border-[#CBD5E1] dark:border-[#383F4B] rounded-2xl p-6 sm:p-7 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15 transition-colors duration-200"
      >
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                <h2
                  id="commodity-form-modal-title"
                  className="text-xl font-bold text-[#202B36] dark:text-[#ECEEF2]"
                >
                  {editingCommodity
                    ? t.commodities.editModalTitle
                    : t.commodities.addModalTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {editingCommodity
                    ? t.commodities.editModalSubtitle
                    : t.commodities.addModalSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                disabled={isSubmittingForm}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] disabled:opacity-50"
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
                leftIcon={<Wheat className="w-4 h-4" />}
              />

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeFormModal}
                  disabled={isSubmittingForm}
                  className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#222730] transition-colors disabled:opacity-50"
                >
                  {t.commodities.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingForm}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed"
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
      </FloatingModalPortal>

      {/* Deactivate Confirmation Modal */}
      <ConfirmDialog
        isOpen={Boolean(confirmDeactivateTarget)}
        title={t.commodities.deactivateConfirmTitle}
        detail={confirmDeactivateTarget?.name}
        confirmLabel={
          togglingId ? t.commodities.deactivating : t.commodities.deactivateConfirmButton
        }
        cancelLabel={t.commodities.cancelButton}
        isConfirming={Boolean(togglingId)}
        onConfirm={() => void handleConfirmDeactivate()}
        onCancel={() => setConfirmDeactivateTarget(null)}
      />
    </WorkspaceLayout>
  );
};
