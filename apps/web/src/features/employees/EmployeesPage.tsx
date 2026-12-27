import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UsersRound,
  UserPlus,
  User,
  Phone,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  MessageCircle,
  X,
  Calendar,
  Link2,
  ShieldCheck,
  Clock,
  Hash,
  Warehouse as WarehouseIcon,
  Search,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { FormInput } from '../../components/FormInput';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingModalPortal } from '../../components/FloatingModalPortal';
import { SuccessDialog } from '../../components/SuccessDialog';
import { useActiveSnapshot } from '../../hooks/useAnimatedPresence';
import {
  EmployeesPageSkeleton,
  WarehouseAssignmentModalSkeleton,
} from '../../components/ShimmerSkeletons';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import { useSupportView } from '../../lib/supportMode';
import {
  getCurrentBusiness,
  getEmployees,
  getWarehouses,
  createEmployeeInvitation,
  updateEmployeeWarehouses,
  peekCachedCurrentBusiness,
  peekCachedEmployees,
  BusinessData,
  EmployeeInvitationResult,
  ActiveEmployee,
  PendingInvitation,
  Warehouse,
} from '../../lib/api';

interface InviteFormValues {
  fullName: string;
  phone: string;
}

interface InviteFormErrors {
  fullName?: string;
  phone?: string;
}

export const EmployeesPage: React.FC = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedEmployeesRes = peekCachedEmployees();

  const [isLoading, setIsLoading] = useState(!(cachedBusiness && cachedEmployeesRes));
  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [userRole, setUserRole] = useState<string>(cachedBusiness?.role || 'OWNER');
  const [employees, setEmployees] = useState<ActiveEmployee[]>(
    cachedEmployeesRes?.employees || []
  );
  const [pendingInvitations, setPendingInvitations] = useState<PendingInvitation[]>(
    cachedEmployeesRes?.pendingInvitations || []
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  // Invite dialog state
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [values, setValues] = useState<InviteFormValues>({
    fullName: '',
    phone: '',
  });
  const [touched, setTouched] = useState<{ fullName: boolean; phone: boolean }>({
    fullName: false,
    phone: false,
  });
  const [errors, setErrors] = useState<InviteFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Success dialog state
  const [invitationResult, setInvitationResult] = useState<EmployeeInvitationResult | null>(null);
  const activeInvitationResult = useActiveSnapshot(invitationResult, Boolean(invitationResult));
  const [copied, setCopied] = useState(false);

  // Assign Warehouse modal state
  const [assigningEmployee, setAssigningEmployee] = useState<ActiveEmployee | null>(null);
  const activeAssigningEmployee = useActiveSnapshot(assigningEmployee, Boolean(assigningEmployee));
  const [availableWarehouses, setAvailableWarehouses] = useState<Warehouse[]>([]);
  const [isLoadingWarehouses, setIsLoadingWarehouses] = useState(false);
  const [selectedWarehouseIds, setSelectedWarehouseIds] = useState<string[]>([]);
  const [initiallyAssignedIds, setInitiallyAssignedIds] = useState<Set<string>>(new Set());
  const [isSavingAssignments, setIsSavingAssignments] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccessMessage, setAssignSuccessMessage] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [staffFilter, setStaffFilter] = useState<'ALL' | 'ACTIVE' | 'PENDING' | 'UNASSIGNED'>('ALL');

  const loadBusinessContext = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setLoadError(null);
      }
      const businessRes = await getCurrentBusiness();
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

      const empRes = await getEmployees();
      setEmployees(empRes.employees || []);
      setPendingInvitations(empRes.pendingInvitations || []);
      setLoadError(null);
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : t.auth.genericError);
      }
    } finally {
      setIsLoading(false);
    }
  }, [navigate, t.auth.genericError]);

  useEffect(() => {
    void loadBusinessContext(false);
  }, [loadBusinessContext]);

  useQueryTagSync(
    ['employees', 'warehouses'],
    () => loadBusinessContext(true),
    { enabled: Boolean(business) }
  );

  const { isSupportView } = useSupportView();
  const canInviteEmployees =
    !isSupportView && (userRole.toUpperCase() === 'OWNER' || userRole.toUpperCase() === 'ADMIN');

  const validateForm = (formVals: InviteFormValues): InviteFormErrors => {
    const nextErrors: InviteFormErrors = {};
    const trimmedName = formVals.fullName.trim();
    const cleanedPhone = formVals.phone.trim().replace(/[\s\-()]/g, '');

    if (!trimmedName) {
      nextErrors.fullName = t.validation.employeeNameRequired;
    } else if (trimmedName.length < 2) {
      nextErrors.fullName = t.validation.employeeNameMinLength;
    }

    if (cleanedPhone.length > 0 && !/^\+?[0-9]{10,15}$/.test(cleanedPhone)) {
      nextErrors.phone = t.validation.phoneInvalid;
    }

    return nextErrors;
  };

  const handleChange = (field: keyof InviteFormValues, value: string) => {
    const updated = { ...values, [field]: value };
    setValues(updated);
    setSubmitError(null);

    if (touched[field]) {
      const currentErrors = validateForm(updated);
      setErrors((prev) => ({
        ...prev,
        [field]: currentErrors[field],
      }));
    }
  };

  const handleBlur = (field: keyof InviteFormValues) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const currentErrors = validateForm(values);
    setErrors((prev) => ({
      ...prev,
      [field]: currentErrors[field],
    }));
  };

  const openInviteDialog = useCallback(() => {
    setValues({ fullName: '', phone: '' });
    setTouched({ fullName: false, phone: false });
    setErrors({});
    setSubmitError(null);
    setInviteDialogOpen(true);
  }, []);

  const closeInviteDialog = () => {
    if (isSubmitting) return;
    setInviteDialogOpen(false);
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setTouched({ fullName: true, phone: true });
    setSubmitError(null);

    const validationErrors = validateForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      const trimmedPhone = values.phone.trim();
      const result = await createEmployeeInvitation({
        fullName: values.fullName.trim(),
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
      });

      setInviteDialogOpen(false);
      setCopied(false);
      setInvitationResult(result);
      await loadBusinessContext();
    } catch (err) {
      const apiErr = err as Error & { code?: string; status?: number };
      if (apiErr.status === 409 || apiErr.code === 'DUPLICATE_PENDING_INVITATION') {
        setSubmitError(apiErr.message || t.employees.duplicatePhoneError);
      } else if (apiErr.status === 403 || apiErr.code === 'FORBIDDEN') {
        setSubmitError(t.employees.permissionDenied);
      } else if (apiErr.status === 401 || apiErr.code === 'UNAUTHORIZED') {
        setSubmitError(t.employees.unauthorizedError);
      } else if (apiErr.status === 400 || apiErr.code === 'VALIDATION_ERROR') {
        setSubmitError(apiErr.message);
      } else {
        setSubmitError(apiErr.message || t.auth.genericError);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyLink = async () => {
    if (!invitationResult?.invitationUrl) return;
    try {
      await navigator.clipboard.writeText(invitationResult.invitationUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback if clipboard API is unavailable
      setCopied(false);
    }
  };

  const handleShareWhatsApp = () => {
    if (!invitationResult?.whatsappUrl) return;
    window.open(invitationResult.whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const formatExpiryDate = (isoDate: string) => {
    try {
      const locale = language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN';
      return new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(isoDate));
    } catch {
      return isoDate;
    }
  };

  const openAssignDialog = async (emp: ActiveEmployee) => {
    setAssignSuccessMessage(null);
    setAssignError(null);
    setAssigningEmployee(emp);

    const currentIds = emp.warehouses.map((w) => w.id);
    setSelectedWarehouseIds(currentIds);
    setInitiallyAssignedIds(new Set(currentIds));
    setIsLoadingWarehouses(true);

    try {
      const res = await getWarehouses();
      setAvailableWarehouses(res.warehouses || []);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsLoadingWarehouses(false);
    }
  };

  const closeAssignDialog = () => {
    if (isSavingAssignments) return;
    setAssigningEmployee(null);
    setAssignError(null);
  };

  const toggleWarehouseSelection = (warehouseId: string) => {
    setSelectedWarehouseIds((prev) =>
      prev.includes(warehouseId)
        ? prev.filter((id) => id !== warehouseId)
        : [...prev, warehouseId]
    );
  };

  const handleSaveAssignments = async () => {
    if (!assigningEmployee || isSavingAssignments) return;

    setIsSavingAssignments(true);
    setAssignError(null);

    try {
      await updateEmployeeWarehouses(assigningEmployee.userId, selectedWarehouseIds);
      setAssigningEmployee(null);
      setAssignSuccessMessage(t.employees.assignSuccess);
      await loadBusinessContext();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsSavingAssignments(false);
    }
  };

  const headerIcon = useMemo(
    () => <UsersRound className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />,
    []
  );

  const headerActions = useMemo(
    () =>
      canInviteEmployees && !loadError ? (
        <button
          type="button"
          onClick={openInviteDialog}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>{t.employees.addEmployee}</span>
        </button>
      ) : null,
    [canInviteEmployees, loadError, openInviteDialog, t.employees.addEmployee]
  );

  const filteredEmployees = useMemo(() => {
    if (staffFilter === 'PENDING') return [];
    const query = searchInput.trim().toLowerCase();
    return employees.filter((emp) => {
      if (staffFilter === 'UNASSIGNED' && emp.warehouses.length > 0) return false;
      if (!query) return true;
      const warehouseText = emp.warehouses
        .map((w) => `${w.name} ${w.warehouseCode}`)
        .join(' ');
      const haystack = [emp.fullName, emp.phone, emp.employeeCode, warehouseText]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [employees, searchInput, staffFilter]);

  const filteredPending = useMemo(() => {
    if (staffFilter === 'ACTIVE' || staffFilter === 'UNASSIGNED') return [];
    const query = searchInput.trim().toLowerCase();
    if (!query) return pendingInvitations;
    return pendingInvitations.filter((inv) => {
      const haystack = [inv.fullName, inv.phone].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [pendingInvitations, searchInput, staffFilter]);

  const hasActiveFilter = Boolean(searchInput.trim()) || staffFilter !== 'ALL';

  const staffFilterOptions = useMemo(
    () => [
      { value: 'ALL', label: t.employees.filterAll },
      { value: 'ACTIVE', label: t.employees.filterActive },
      { value: 'PENDING', label: t.employees.filterPending },
      { value: 'UNASSIGNED', label: t.employees.filterUnassigned },
    ],
    [
      t.employees.filterActive,
      t.employees.filterAll,
      t.employees.filterPending,
      t.employees.filterUnassigned,
    ]
  );

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="space-y-6">
        <PageHeader
          icon={headerIcon}
          title={t.employees.pageTitle}
          subtitle={t.employees.pageSubtitle}
          actions={headerActions}
        />

        {/* Summary Counts + Quick Search / Staff Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="px-3 py-1.5 rounded-full bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] text-[#202B36] dark:text-[#ECEEF2]">
              {t.employees.totalCount}: {isLoading ? '—' : employees.length + pendingInvitations.length}
            </span>
            <span className="px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
              {t.employees.statusActive}: {isLoading ? '—' : employees.length}
            </span>
            <span className="px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
              {t.employees.statusPending}: {isLoading ? '—' : pendingInvitations.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div className="relative flex-1 min-w-52 sm:w-72 sm:flex-initial">
              <Search className="w-4 h-4 text-[#64748B] dark:text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.employees.searchPlaceholder}
                aria-label={t.employees.searchPlaceholder}
                className="w-full h-10 pl-10 pr-9 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] text-sm text-[#202B36] dark:text-[#ECEEF2] placeholder-[#64748B]/70 dark:placeholder-[#AAB5C2]/60 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#38BDF8]/30 focus:border-[#15548A] dark:focus:border-[#38BDF8]"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label={t.employees.clearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <FloatingSelect
              ariaLabel={t.employees.filterLabel}
              value={staffFilter}
              onChange={(nextValue) =>
                setStaffFilter(nextValue as 'ALL' | 'ACTIVE' | 'PENDING' | 'UNASSIGNED')
              }
              options={staffFilterOptions}
              className="w-48"
              triggerClassName="h-10 rounded-xl text-xs"
            />

            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setStaffFilter('ALL');
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-red-300 bg-red-50/70 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100/80 dark:border-red-800/70 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t.warehouseHistory.clearFilters}</span>
              </button>
            )}
          </div>
        </div>

        <SuccessDialog
          isOpen={Boolean(assignSuccessMessage)}
          title={t.employees.pageTitle}
          message={assignSuccessMessage}
          onClose={() => setAssignSuccessMessage(null)}
        />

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

        {/* Loading, Empty State, or Employee & Pending Lists */}
        {isLoading ? (
          <EmployeesPageSkeleton />
        ) : employees.length === 0 && pendingInvitations.length === 0 ? (
          <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4 transition-colors duration-200">
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#2A2F38] flex items-center justify-center text-[#15548A] dark:text-[#F4C452]">
              <UsersRound className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                {t.employees.emptyTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                {t.employees.emptyDesc}
              </p>
            </div>
            {canInviteEmployees ? (
              <button
                type="button"
                onClick={openInviteDialog}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all"
              >
                <UserPlus className="w-4 h-4" />
                <span>{t.employees.addEmployee}</span>
              </button>
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-1">
                {t.employees.onlyOwnerAdminNote}
              </p>
            )}
          </div>
        ) : filteredEmployees.length === 0 && filteredPending.length === 0 ? (
          <div
            key={`empty:${staffFilter}`}
            className="dhaanya-page-enter bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4 transition-colors duration-200"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#2A2F38] flex items-center justify-center text-[#15548A] dark:text-[#E5E7EB]">
              <Search className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                {t.employees.emptySearchTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                {t.employees.emptySearchDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setStaffFilter('ALL');
              }}
              className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-300 bg-red-50/70 text-xs sm:text-sm font-semibold text-red-700 hover:bg-red-100/80 dark:border-red-800/70 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
            >
              <X className="w-4 h-4" />
              <span>{t.warehouseHistory.clearFilters}</span>
            </button>
          </div>
        ) : (
          <div key={staffFilter} className="space-y-8 dhaanya-page-enter">
            {/* Active Employees Section */}
            {staffFilter !== 'PENDING' && (
              <section className="space-y-3" aria-label={t.employees.activeEmployeesTitle}>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-base sm:text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {t.employees.activeEmployeesTitle}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
                    {filteredEmployees.length}
                  </span>
                </div>

                {filteredEmployees.length === 0 ? (
                  <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 text-sm text-[#64748B] dark:text-[#9CA3AF]">
                    {hasActiveFilter ? t.employees.emptySearchDesc : t.employees.emptyDesc}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredEmployees.map((emp) => (
                    <article
                      key={emp.membershipId}
                      className="group relative bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl shadow-xs flex flex-col justify-between transition-[border-color,box-shadow] duration-200 hover:border-[#15548A]/45 hover:shadow-sm dark:hover:border-[#525B6B]/45"
                    >
                      {canInviteEmployees && (
                        <button
                          type="button"
                          onClick={() => openAssignDialog(emp)}
                          className="absolute top-4 right-4 z-10 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] text-[#15548A] dark:text-[#E5E7EB] hover:border-[#15548A] dark:hover:border-[#525B6B] transition-colors shrink-0"
                        >
                          <WarehouseIcon className="w-3.5 h-3.5" />
                          <span>{t.employees.assignWarehouseButton}</span>
                        </button>
                      )}

                      <Link
                        to={`${ROUTES.OWNER.EMPLOYEES}/${encodeURIComponent(emp.userId)}`}
                        aria-label={`${t.employees.viewDetails}: ${emp.fullName}`}
                        className="flex h-full flex-col justify-between gap-4 p-5 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#258DB1]"
                      >
                        <div className={canInviteEmployees ? 'pr-32 sm:pr-36' : ''}>
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {emp.employeeCode && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#E5E7EB]">
                                  <Hash className="w-3 h-3" />
                                  <span>{emp.employeeCode}</span>
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                <span>{t.employees.statusActive}</span>
                              </span>
                            </div>

                            <h3 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2] group-hover:text-[#15548A] dark:group-hover:text-[#38BDF8] transition-colors truncate pt-0.5">
                              {emp.fullName}
                            </h3>
                          </div>
                        </div>

                        <div className="space-y-2.5 pt-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] text-xs">
                          <div className="flex items-center gap-2 text-[#64748B] dark:text-[#9CA3AF]">
                            <Phone className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                            <span className="font-mono font-medium text-[#202B36] dark:text-[#ECEEF2]">
                              {emp.phone || t.employees.noPhoneLabel}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                              <WarehouseIcon className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                              <span>{t.employees.assignedWarehousesLabel}</span>
                            </span>
                            {emp.warehouses.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {emp.warehouses.map((wh) => (
                                  <span
                                    key={wh.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-[11px] font-semibold text-[#202B36] dark:text-[#ECEEF2]"
                                  >
                                    <span>{wh.name}</span>
                                    <span className="font-mono text-[#64748B] dark:text-[#9CA3AF]">
                                      ({wh.warehouseCode})
                                    </span>
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-amber-900 dark:text-amber-200 font-medium">
                                <Clock className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />
                                <span>{t.employees.warehouseAssignmentPending}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </Link>
                    </article>
                  ))}
                </div>
                )}
              </section>
            )}

            {/* Pending Invitations Section (strictly separate from active employees) */}
            {filteredPending.length > 0 && (
              <section className="space-y-3" aria-label={t.employees.pendingInvitationsTitle}>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-base sm:text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {t.employees.pendingInvitationsTitle}
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                      {filteredPending.length}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-0.5">
                    {t.employees.pendingInvitationsDesc}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredPending.map((inv) => (
                    <div
                      key={inv.id}
                      className="bg-white dark:bg-[#181B20] border border-dashed border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-3 transition-colors duration-200"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                            <Clock className="w-3 h-3 text-[#F4B51B]" />
                            <span>{t.employees.statusPending}</span>
                          </span>
                          <h3 className="text-base font-bold text-[#202B36] dark:text-[#ECEEF2] truncate pt-0.5">
                            {inv.fullName}
                          </h3>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                        <div className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                          <span className="font-mono">
                            {inv.phone || t.employees.noPhoneLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t.employees.expiresOnLabel}: {formatExpiryDate(inv.expiresAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Assign Warehouse Modal */}
      <FloatingModalPortal
        isOpen={Boolean(assigningEmployee)}
        onClose={closeAssignDialog}
        disableBackdropClose={isSavingAssignments}
        ariaLabelledBy="assign-warehouse-dialog-title"
        backdropClassName="z-50 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px]"
        panelClassName="w-full max-w-lg bg-white dark:bg-[#181B20] border border-[#CBD5E1] dark:border-[#383F4B] rounded-2xl p-6 sm:p-7 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15 transition-colors duration-200 space-y-5"
      >
            {activeAssigningEmployee && (
              <>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                <h2
                  id="assign-warehouse-dialog-title"
                  className="text-xl font-bold text-[#202B36] dark:text-[#ECEEF2]"
                >
                  {t.employees.assignModalTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {t.employees.assignModalSubtitle}{' '}
                  <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                    {activeAssigningEmployee.fullName}
                  </span>
                  {activeAssigningEmployee.employeeCode ? ` (${activeAssigningEmployee.employeeCode})` : ''}.
                </p>
              </div>
              <button
                type="button"
                onClick={closeAssignDialog}
                disabled={isSavingAssignments}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] disabled:opacity-50"
                aria-label={t.employees.cancelButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {assignError && (
              <div
                className="p-3.5 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span className="font-semibold">{assignError}</span>
              </div>
            )}

            {isLoadingWarehouses ? (
              <WarehouseAssignmentModalSkeleton />
            ) : availableWarehouses.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] text-center text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                {t.employees.assignNoWarehouses}
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {availableWarehouses.map((wh) => {
                  const isChecked = selectedWarehouseIds.includes(wh.id);
                  const wasAlreadyAssigned = initiallyAssignedIds.has(wh.id);
                  const locationText = [wh.city, wh.state].filter(Boolean).join(', ');

                  return (
                    <label
                      key={wh.id}
                      className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                        isChecked
                          ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A]/5 dark:bg-[#4B5563]/10'
                          : 'border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isSavingAssignments}
                        onChange={() => toggleWarehouseSelection(wh.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#15548A] focus:ring-[#15548A]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] truncate">
                            {wh.name}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] text-[10px] font-mono font-bold text-[#15548A] dark:text-[#E5E7EB]">
                              {wh.warehouseCode}
                            </span>
                            {wasAlreadyAssigned && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                {t.employees.assignAlreadyAssigned}
                              </span>
                            )}
                          </div>
                        </div>
                        {(locationText || wh.storageFocus) && (
                          <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                            {[locationText, wh.storageFocus].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
              <span className="text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
                {selectedWarehouseIds.length} {t.employees.assignSelectedCount}
              </span>
              <div className="flex flex-col-reverse sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={closeAssignDialog}
                  disabled={isSavingAssignments}
                  className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#222730] transition-colors disabled:opacity-50"
                >
                  {t.employees.cancelButton}
                </button>
                <button
                  type="button"
                  onClick={handleSaveAssignments}
                  disabled={isSavingAssignments || isLoadingWarehouses || availableWarehouses.length === 0}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSavingAssignments ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.employees.assignSaving}</span>
                    </>
                  ) : (
                    <span>{t.employees.assignSaveButton}</span>
                  )}
                </button>
              </div>
            </div>
              </>
            )}
      </FloatingModalPortal>

      {/* Invite Employee Dialog */}
      <FloatingModalPortal
        isOpen={inviteDialogOpen}
        onClose={closeInviteDialog}
        disableBackdropClose={isSubmitting}
        ariaLabelledBy="invite-employee-dialog-title"
        backdropClassName="z-50 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px]"
        panelClassName="w-full max-w-md bg-white dark:bg-[#181B20] border border-[#CBD5E1] dark:border-[#383F4B] rounded-2xl p-6 sm:p-7 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15 transition-colors duration-200"
      >
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                <h2
                  id="invite-employee-dialog-title"
                  className="text-xl font-bold text-[#202B36] dark:text-[#ECEEF2]"
                >
                  {t.employees.dialogTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                  {t.employees.dialogSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeInviteDialog}
                disabled={isSubmitting}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] disabled:opacity-50"
                aria-label={t.employees.cancelButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submitError && (
              <div
                className="mb-5 p-3.5 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span className="font-semibold">{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormInput
                id="invite-employee-fullname"
                label={t.employees.fullNameLabel}
                type="text"
                autoComplete="name"
                value={values.fullName}
                disabled={isSubmitting}
                placeholder={t.employees.fullNamePlaceholder}
                error={touched.fullName ? errors.fullName : undefined}
                onChange={(e) => handleChange('fullName', e.target.value)}
                onBlur={() => handleBlur('fullName')}
                leftIcon={<User className="w-4 h-4" />}
              />

              <FormInput
                id="invite-employee-phone"
                label={t.employees.phoneLabel}
                type="tel"
                autoComplete="tel"
                value={values.phone}
                disabled={isSubmitting}
                placeholder={t.employees.phonePlaceholder}
                error={touched.phone ? errors.phone : undefined}
                onChange={(e) => handleChange('phone', e.target.value)}
                onBlur={() => handleBlur('phone')}
                leftIcon={<Phone className="w-4 h-4" />}
              />

              {/* Fixed EMPLOYEE role indicator (non-selectable) */}
              <div className="p-3 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                  {t.employees.roleBadgeLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t.employees.roleEmployee}</span>
                </span>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeInviteDialog}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#222730] transition-colors disabled:opacity-50"
                >
                  {t.employees.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.employees.sending}</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      <span>{t.employees.sendButton}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
      </FloatingModalPortal>

      {/* Invitation Success Dialog */}
      <FloatingModalPortal
        isOpen={Boolean(invitationResult)}
        onClose={() => setInvitationResult(null)}
        ariaLabelledBy="invite-success-dialog-title"
        backdropClassName="z-50 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px]"
        panelClassName="w-full max-w-lg bg-white dark:bg-[#181B20] border border-[#CBD5E1] dark:border-[#383F4B] rounded-2xl p-6 sm:p-7 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15 transition-colors duration-200 space-y-5"
      >
            {activeInvitationResult && (
              <>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2
                    id="invite-success-dialog-title"
                    className="text-xl font-bold text-[#202B36] dark:text-[#ECEEF2]"
                  >
                    {t.employees.successTitle}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#9CA3AF]">
                    {t.employees.successSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInvitationResult(null)}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#9CA3AF] hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229]"
                aria-label={t.employees.doneButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary details */}
            <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                  <span>{t.employees.employeeNameLabel}</span>
                </span>
                <span className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                  {activeInvitationResult.fullName}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#258DB1]" />
                  <span>{t.employees.expiresAtLabel}</span>
                </span>
                <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                  {formatExpiryDate(activeInvitationResult.expiresAt)}
                </span>
              </div>

              <div className="pt-2 border-t border-[#E5E9EF] dark:border-[#2A2F38] space-y-1.5">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                  <span>{t.employees.invitationLinkLabel}</span>
                </span>
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] font-mono text-[11px] text-[#202B36] dark:text-[#ECEEF2] break-all select-all">
                  {activeInvitationResult.invitationUrl}
                </div>
              </div>
            </div>

            {/* Sharing & Done Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] hover:border-[#15548A] dark:hover:border-[#525B6B] text-[#202B36] dark:text-[#ECEEF2] font-semibold text-xs sm:text-sm transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-300">
                      {t.employees.copiedLink}
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#15548A] dark:text-[#E5E7EB]" />
                    <span>{t.employees.copyLink}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t.employees.shareWhatsApp}</span>
              </button>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => setInvitationResult(null)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm transition-colors"
              >
                {t.employees.doneButton}
              </button>
            </div>
              </>
            )}
      </FloatingModalPortal>
    </WorkspaceLayout>
  );
};
