import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building2,
  User,
  BadgeCheck,
  Clock,
  LogOut,
  Loader2,
  AlertTriangle,
  Warehouse as WarehouseIcon,
  MapPin,
  Hash,
  Package,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import {
  getCurrentBusiness,
  getWarehouses,
  getWarehouseCommodities,
  BusinessData,
  Warehouse,
  WarehouseCommodity,
} from '../../lib/api';

export const EmployeeLandingPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [commoditiesByWarehouse, setCommoditiesByWarehouse] = useState<
    Record<string, WarehouseCommodity[]>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const loadEmployeeWorkspace = useCallback(async () => {
    if (!user?.id) return;

    setIsLoading(true);
    setError(null);
    setBusiness(null);
    setWarehouses([]);

    try {
      const res = await getCurrentBusiness();

      if (!res?.hasBusiness || !res.business) {
        navigate('/onboarding', { replace: true });
        return;
      }

      const role = (res.business.role || '').toUpperCase();
      if (role === 'OWNER' || role === 'ADMIN') {
        navigate('/dashboard', { replace: true });
        return;
      }

      if (role !== 'EMPLOYEE') {
        setError('Active EMPLOYEE membership is required for this page.');
        return;
      }

      setBusiness(res.business);

      const whRes = await getWarehouses();
      const activeAssignedWarehouses = (whRes.warehouses || []).filter(
        (w) => (w.status || '').toUpperCase() === 'ACTIVE'
      );
      setWarehouses(activeAssignedWarehouses);

      if (activeAssignedWarehouses.length > 0) {
        const commResults = await Promise.allSettled(
          activeAssignedWarehouses.map((w) => getWarehouseCommodities(w.id))
        );
        const nextMap: Record<string, WarehouseCommodity[]> = {};
        activeAssignedWarehouses.forEach((w, idx) => {
          const r = commResults[idx];
          if (r && r.status === 'fulfilled') {
            nextMap[w.id] = r.value.commodities || [];
          } else {
            nextMap[w.id] = [];
          }
        });
        setCommoditiesByWarehouse(nextMap);
      } else {
        setCommoditiesByWarehouse({});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsLoading(false);
    }
  }, [navigate, t.auth.genericError, user?.id]);

  useEffect(() => {
    loadEmployeeWorkspace();
  }, [loadEmployeeWorkspace]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
  };

  const fullName = user?.user_metadata?.full_name || user?.email || '';

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col justify-between transition-colors duration-200">
      {/* Top Navbar */}
      <header className="bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 sm:px-8 h-16 sticky top-0 z-40 shadow-2xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700 shrink-0">
            <img
              src="/brand/dhaanyaos-logo.png"
              alt="DhaanyaOS Logo"
              className="h-8 w-auto object-contain"
            />
          </div>
          <span className="hidden sm:inline text-sm font-extrabold tracking-tight text-[#15548A] dark:text-[#38BDF8]">
            {t.brand.name}
          </span>
          {business?.name && (
            <>
              <div className="hidden sm:block h-5 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] min-w-0 max-w-xs">
                <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span className="text-xs font-bold truncate">{business.name}</span>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageSelector />
          <ThemeToggle />
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-[#15548A] dark:text-[#38BDF8] transition-colors disabled:opacity-50"
          >
            {isSigningOut ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span className="hidden sm:inline">{t.dashboard.signingOut}</span>
              </>
            ) : (
              <>
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.dashboard.signOutButton}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-8">
        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.loadingBusiness}
            </p>
          </div>
        ) : error ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 shadow-xs space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs sm:text-sm text-red-700 dark:text-red-300">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-red-800 dark:text-red-200">
                  {t.employeeHome.loadErrorTitle}
                </p>
                <p>{error}</p>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={loadEmployeeWorkspace}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{t.employeeHome.retryButton}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Welcome & Employee Identity Banner */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{t.employeeHome.badge}</span>
                    </span>
                    {business?.employeeCode && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                        <Hash className="w-3.5 h-3.5" />
                        <span>{business.employeeCode}</span>
                      </span>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">
                    <span>{t.employeeHome.welcomeTitle}</span>
                    {fullName && (
                      <span className="text-[#15548A] dark:text-[#38BDF8] inline-flex items-center gap-1.5">
                        <User className="w-6 h-6 shrink-0" />
                        <span>{fullName}</span>
                      </span>
                    )}
                  </h1>
                  <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeeHome.welcomeSubtitle}
                  </p>
                </div>

                {business?.name && (
                  <div className="sm:text-right p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] shrink-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] block">
                      {t.employeeHome.businessNameLabel}
                    </span>
                    <span className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {business.name}
                    </span>
                  </div>
                )}
              </div>
            </section>

            {/* My Warehouses Section */}
            <section className="space-y-4" aria-label={t.employeeHome.myWarehousesHeading}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                  <h2 className="text-xl sm:text-2xl font-bold text-[#202B36] dark:text-[#F3F4F6] flex items-center gap-2.5">
                    <WarehouseIcon className="w-6 h-6 text-[#15548A] dark:text-[#38BDF8]" />
                    <span>{t.employeeHome.myWarehousesHeading}</span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                      {warehouses.length}
                    </span>
                  </h2>
                  <p className="mt-0.5 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeeHome.myWarehousesSubtitle}
                  </p>
                </div>
              </div>

              {warehouses.length === 0 ? (
                <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center text-amber-700 dark:text-[#F4B51B]">
                    <Clock className="w-7 h-7" />
                  </div>
                  <div className="max-w-md space-y-1.5">
                    <h3 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.employeeHome.pendingWarehouseTitle}
                    </h3>
                    <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                      {t.employeeHome.pendingWarehouseDesc}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {warehouses.map((wh) => {
                    const isActive = (wh.status || '').toUpperCase() === 'ACTIVE';
                    const locationParts = [wh.city, wh.state].filter(Boolean);
                    const locationText =
                      locationParts.length > 0
                        ? locationParts.join(', ')
                        : t.warehouses.noLocation;

                    return (
                      <Link
                        key={wh.id}
                        to={`/employee/warehouses/${encodeURIComponent(wh.id)}`}
                        className="group bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] hover:border-[#15548A] dark:hover:border-[#38BDF8] rounded-2xl p-5 sm:p-6 shadow-xs hover:shadow-md flex flex-col justify-between gap-4 transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                              <Hash className="w-3 h-3" />
                              <span>{wh.warehouseCode}</span>
                            </span>

                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                isActive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isActive ? 'bg-emerald-500' : 'bg-slate-400'
                                }`}
                              />
                              <span>
                                {isActive ? t.warehouses.statusActive : wh.status}
                              </span>
                            </span>
                          </div>

                          <h3 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6] group-hover:text-[#15548A] dark:group-hover:text-[#38BDF8] transition-colors truncate">
                            {wh.name}
                          </h3>

                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 font-medium">
                            <Package className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />
                            <span className="truncate">
                              {wh.storageFocus || t.warehouses.generalStorage}
                            </span>
                          </div>

                          <div className="space-y-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                            <div className="flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#258DB1] shrink-0" />
                              <span className="font-medium text-[#202B36] dark:text-[#F3F4F6] truncate">
                                {locationText}
                              </span>
                            </div>
                            {wh.address && (
                              <p className="pl-5 text-[11px] line-clamp-2">
                                {wh.address}
                              </p>
                            )}
                          </div>

                          {/* Assigned Commodities */}
                          {(() => {
                            const assignedCommodities = commoditiesByWarehouse[wh.id] || [];
                            const visibleLimit = 3;
                            const visibleCommodities = assignedCommodities.slice(0, visibleLimit);
                            const extraCount = assignedCommodities.length - visibleLimit;

                            return (
                              <div className="pt-2 border-t border-[#E5E9EF]/70 dark:border-[#374151]/70 space-y-1.5">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                                  <Package className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8]" />
                                  <span>{t.warehouses.assignedCommoditiesLabel}</span>
                                </span>
                                {assignedCommodities.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {visibleCommodities.map((comm) => (
                                      <span
                                        key={comm.commodityId}
                                        className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[11px] font-semibold text-[#202B36] dark:text-[#F3F4F6]"
                                      >
                                        {comm.name}
                                      </span>
                                    ))}
                                    {extraCount > 0 && (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#15548A]/10 dark:bg-[#38BDF8]/15 text-[11px] font-bold text-[#15548A] dark:text-[#38BDF8]">
                                        {t.warehouses.moreCommodities.replace(
                                          '{count}',
                                          String(extraCount)
                                        )}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-[11px] italic text-[#64748B] dark:text-[#AAB5C2]">
                                    {t.warehouses.noCommoditiesAssigned}
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between text-xs font-bold text-[#15548A] dark:text-[#38BDF8]">
                          <span>{t.employeeHome.openWarehouseAction}</span>
                          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] py-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2]">
        <p>{t.footer.copyright}</p>
      </footer>
    </div>
  );
};
