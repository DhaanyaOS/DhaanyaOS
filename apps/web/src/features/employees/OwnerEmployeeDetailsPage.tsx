import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Hash,
  Phone,
  ShieldAlert,
  UserRound,
  Wallet,
  Warehouse as WarehouseIcon,
  X,
} from 'lucide-react';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { PageHeader } from '../../components/PageHeader';
import { OwnerWarehouseDetailSkeleton } from '../../components/ShimmerSkeletons';
import { ScopedStockHistorySection } from '../stock/ScopedStockHistorySection';
import { useTranslation } from '../../i18n/LanguageContext';
import { useQueryTagSync } from '../../hooks/useQueryTagSync';
import { ROUTES, getRoleHomeRoute } from '../../lib/routes';
import {
  ActiveEmployee,
  BusinessCommodity,
  BusinessData,
  Warehouse,
  getCommodities,
  getCurrentBusiness,
  getEmployees,
  getWarehouses,
  peekCachedCommodities,
  peekCachedCurrentBusiness,
  peekCachedEmployees,
  peekCachedWarehouses,
} from '../../lib/api';

export const OwnerEmployeeDetailsPage: React.FC = () => {
  const { employeeId } = useParams<{ employeeId: string }>();
  const { t, language } = useTranslation();
  const navigate = useNavigate();

  const cachedBusinessRes = peekCachedCurrentBusiness();
  const cachedBusiness =
    cachedBusinessRes?.hasBusiness && cachedBusinessRes.business ? cachedBusinessRes.business : null;
  const cachedEmployee = employeeId
    ? peekCachedEmployees()?.employees.find(
        (item) => item.userId === employeeId || item.membershipId === employeeId
      ) || null
    : null;
  const cachedWarehouses = peekCachedWarehouses()?.warehouses || [];
  const cachedCommodities = peekCachedCommodities('')?.commodities || [];

  const [business, setBusiness] = useState<BusinessData | null>(cachedBusiness);
  const [employee, setEmployee] = useState<ActiveEmployee | null>(cachedEmployee);
  const [warehouses, setWarehouses] = useState<Warehouse[]>(cachedWarehouses);
  const [commodities, setCommodities] = useState<BusinessCommodity[]>(cachedCommodities);
  const [isPaycheckModalOpen, setIsPaycheckModalOpen] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(!(cachedBusiness && cachedEmployee));
  const [pageError, setPageError] = useState<string | null>(null);

  const loadDetails = useCallback(
    async (silent = false) => {
      if (!employeeId) {
        if (!silent) {
          setPageError(t.employees.notFoundDesc);
          setIsLoadingDetails(false);
        }
        return;
      }

      if (!silent) {
        const hasCached = Boolean(
          peekCachedCurrentBusiness()?.business &&
            peekCachedEmployees()?.employees.some(
              (item) => item.userId === employeeId || item.membershipId === employeeId
            )
        );
        if (!hasCached) {
          setIsLoadingDetails(true);
        }
        setPageError(null);
      }
      try {
        const businessResult = await getCurrentBusiness();
        if (!businessResult.hasBusiness || !businessResult.business) {
          navigate(ROUTES.ONBOARDING, { replace: true });
          return;
        }
        const role = (businessResult.business.role || '').toUpperCase();
        if (role !== 'OWNER' && role !== 'ADMIN') {
          navigate(getRoleHomeRoute(role), { replace: true });
          return;
        }
        setBusiness(businessResult.business);

        const [employeesRes, warehousesRes, commoditiesRes] = await Promise.all([
          getEmployees(),
          getWarehouses(),
          getCommodities(''),
        ]);

        const foundEmployee = (employeesRes.employees || []).find(
          (item) => item.userId === employeeId || item.membershipId === employeeId
        );
        if (!foundEmployee) {
          if (!silent) {
            setEmployee(null);
            setPageError(t.employees.notFoundDesc);
          }
          return;
        }

        setEmployee(foundEmployee);
        setWarehouses(warehousesRes.warehouses || []);
        setCommodities(commoditiesRes.commodities || []);
        setPageError(null);
      } catch (error) {
        if (!silent) {
          setPageError(error instanceof Error ? error.message : t.employees.notFoundDesc);
        }
      } finally {
        if (!silent) setIsLoadingDetails(false);
      }
    },
    [employeeId, navigate, t.employees.notFoundDesc]
  );

  useEffect(() => {
    void loadDetails(false);
  }, [loadDetails]);

  useQueryTagSync(
    ['employees', 'warehouses', 'commodities'],
    () => loadDetails(true),
    { enabled: Boolean(employeeId && business) }
  );

  useEffect(() => {
    if (!isPaycheckModalOpen) return;

    const { body } = document;
    const prevOverflow = body.style.overflow;
    body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsPaycheckModalOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPaycheckModalOpen]);

  const actorUserId = employee?.userId || employeeId;

  const formatDate = (isoString: string) => {
    try {
      return new Intl.DateTimeFormat(
        language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN',
        { day: 'numeric', month: 'short', year: 'numeric' }
      ).format(new Date(isoString));
    } catch {
      return isoString.slice(0, 10);
    }
  };

  return (
    <WorkspaceLayout businessName={business?.name} role={business?.role}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to={ROUTES.OWNER.EMPLOYEES}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#15548A] dark:text-[#E5E7EB] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t.employees.backToEmployees}</span>
          </Link>
        </div>

        {isLoadingDetails ? (
          <OwnerWarehouseDetailSkeleton />
        ) : pageError || !employee ? (
          <div className="bg-white dark:bg-[#181B20] border border-red-200 dark:border-red-900 rounded-2xl p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h1 className="text-lg font-bold text-[#202B36] dark:text-[#ECEEF2]">
                {t.employees.notFoundTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#9CA3AF]">
                {pageError || t.employees.notFoundDesc}
              </p>
            </div>
            <Link
              to={ROUTES.OWNER.EMPLOYEES}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] text-white text-xs font-semibold hover:bg-[#10426e]"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.employees.backToEmployees}</span>
            </Link>
          </div>
        ) : (
          <>
            <PageHeader
              icon={<UserRound className="w-7 h-7 text-[#15548A] dark:text-[#E5E7EB]" />}
              title={employee.fullName}
              subtitle={t.employees.historyDescription}
              badge={
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {t.employees.statusActive}
                </span>
              }
              actions={
                <button
                  type="button"
                  onClick={() => setIsPaycheckModalOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors"
                >
                  <Wallet className="w-4 h-4" />
                  <span>{t.employees.paycheckButton}</span>
                </button>
              }
            />

            {/* Top Employee Details Card */}
            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-4 py-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {t.employees.fullNameLabel}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    <UserRound className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#E5E7EB]" />
                    <span className="truncate">{employee.fullName}</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-4 py-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {t.auth.phoneLabel}
                  </p>
                  <p className="mt-1 flex items-center gap-2 font-mono text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    <Phone className="h-4 w-4 shrink-0 text-[#258DB1]" />
                    <span>{employee.phone || t.employees.noPhoneLabel}</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-4 py-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {t.employeeHome.employeeCodeLabel}
                  </p>
                  <p className="mt-1 flex items-center gap-2 font-mono text-sm font-bold text-[#15548A] dark:text-[#E5E7EB]">
                    <Hash className="h-4 w-4 shrink-0" />
                    <span>{employee.employeeCode || '—'}</span>
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-4 py-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {t.employees.joinedOn}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-sm font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    <Calendar className="h-4 w-4 shrink-0 text-[#258DB1]" />
                    <span>{formatDate(employee.joinedAt)}</span>
                  </p>
                </div>
              </div>

              <div className="border-t border-[#E5E9EF] pt-3.5 dark:border-[#2A2F38]">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                  <WarehouseIcon className="h-3.5 w-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                  <span>{t.employees.assignedWarehousesLabel}</span>
                </p>
                {employee.warehouses.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {employee.warehouses.map((wh) => (
                      <Link
                        key={wh.id}
                        to={`${ROUTES.OWNER.WAREHOUSES}/${encodeURIComponent(wh.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-1.5 text-xs font-semibold text-[#202B36] transition-colors hover:border-[#15548A] hover:text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:hover:border-[#525B6B] dark:hover:text-white"
                      >
                        <span>{wh.name}</span>
                        <span className="font-mono text-[#64748B] dark:text-[#9CA3AF]">
                          ({wh.warehouseCode})
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200/70 bg-amber-50/80 px-2.5 py-1 text-xs font-medium text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#F4B51B]" />
                    <span>{t.employees.warehouseAssignmentPending}</span>
                  </div>
                )}
              </div>
            </section>

            {/* Unified Stock Transaction History */}
            <ScopedStockHistorySection
              lockedActorUserId={actorUserId}
              warehouses={warehouses}
              commodities={commodities}
              exportFilenamePrefix={`${
                employee.fullName
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-+|-+$/g, '') || 'employee'
              }-stock-history`}
              title={t.warehouseHistory.title}
              description={t.employees.historyDescription}
            />
          </>
        )}
      </div>

      {/* Dummy Paycheck Details Modal */}
      {isPaycheckModalOpen &&
        employee &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="employee-paycheck-modal-title"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                setIsPaycheckModalOpen(false);
              }
            }}
          >
            <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E9EF] bg-white shadow-2xl dark:border-[#2A2F38] dark:bg-[#181B20]">
              <header className="flex items-start justify-between gap-4 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
                <div>
                  <div className="mb-1.5 h-1 w-8 rounded-full bg-[#F4B51B]" />
                  <h2
                    id="employee-paycheck-modal-title"
                    className="text-base font-bold text-[#202B36] dark:text-[#ECEEF2]"
                  >
                    {t.employees.paycheckTitle}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                    {t.employees.paycheckSubtitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPaycheckModalOpen(false)}
                  aria-label={t.workspace.closeDialog}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:border-[#15548A] hover:text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:border-[#525B6B] dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </header>

              <div className="space-y-4 px-5 py-4 text-xs">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                  {t.employees.paycheckComingSoon}
                </div>

                <dl className="space-y-2.5 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-4 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.employees.fullNameLabel}</dt>
                    <dd className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                      {employee.fullName}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#64748B] dark:text-[#9CA3AF]">{t.auth.phoneLabel}</dt>
                    <dd className="font-mono font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                      {employee.phone || t.employees.noPhoneLabel}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#64748B] dark:text-[#9CA3AF]">
                      {t.employeeHome.employeeCodeLabel}
                    </dt>
                    <dd className="font-mono font-semibold text-[#15548A] dark:text-[#E5E7EB]">
                      {employee.employeeCode || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[#E5E9EF] pt-2.5 dark:border-[#2A2F38]">
                    <dt className="text-[#64748B] dark:text-[#9CA3AF]">Monthly Base Pay</dt>
                    <dd className="font-bold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                      —
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[#64748B] dark:text-[#9CA3AF]">Net Payable</dt>
                    <dd className="font-bold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                      —
                    </dd>
                  </div>
                </dl>
              </div>

              <footer className="flex justify-end border-t border-[#E5E9EF] px-5 py-3.5 dark:border-[#2A2F38]">
                <button
                  type="button"
                  onClick={() => setIsPaycheckModalOpen(false)}
                  className="h-9 rounded-xl bg-[#15548A] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#10426e] dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
                >
                  {t.commodities.cancelButton}
                </button>
              </footer>
            </div>
          </div>,
          document.body
        )}
    </WorkspaceLayout>
  );
};
