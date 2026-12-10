import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Building2,
  Warehouse as WarehouseIcon,
  ArrowLeft,
  ChevronRight,
  Hash,
  MapPin,
  Package,
  Boxes,
  ArrowDownToLine,
  ArrowUpFromLine,
  LogOut,
  Loader2,
  ShieldAlert,
  Info,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import {
  getCurrentBusiness,
  getWarehouseById,
  getWarehouseCommodities,
  BusinessData,
  Warehouse,
  WarehouseCommodity,
} from '../../lib/api';

export const EmployeeWarehouseDashboardPage: React.FC = () => {
  const { warehouseId } = useParams<{ warehouseId: string }>();
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [assignedCommodities, setAssignedCommodities] = useState<WarehouseCommodity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const loadWarehouseDashboard = useCallback(async () => {
    if (!warehouseId) {
      setError(t.employeeWarehouse.accessDeniedDesc);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    setBusiness(null);
    setWarehouse(null);
    setAssignedCommodities([]);

    try {
      const businessRes = await getCurrentBusiness();
      if (!businessRes?.hasBusiness || !businessRes.business) {
        navigate('/onboarding', { replace: true });
        return;
      }

      const role = (businessRes.business.role || '').toUpperCase();
      if (role === 'OWNER' || role === 'ADMIN') {
        navigate('/dashboard', { replace: true });
        return;
      }

      if (role !== 'EMPLOYEE') {
        setError(t.employeeWarehouse.accessDeniedDesc);
        return;
      }

      setBusiness(businessRes.business);

      // Always validate current assignment and fetch only this warehouse's commodities from backend
      const [whRes, commRes] = await Promise.all([
        getWarehouseById(warehouseId),
        getWarehouseCommodities(warehouseId),
      ]);

      if (!whRes?.warehouse || (whRes.warehouse.status || '').toUpperCase() !== 'ACTIVE') {
        setError(t.employeeWarehouse.accessDeniedDesc);
        return;
      }

      setWarehouse(whRes.warehouse);
      setAssignedCommodities(commRes.commodities || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t.employeeWarehouse.accessDeniedDesc
      );
    } finally {
      setIsLoading(false);
    }
  }, [navigate, t.employeeWarehouse.accessDeniedDesc, warehouseId]);

  useEffect(() => {
    loadWarehouseDashboard();
  }, [loadWarehouseDashboard]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
  };

  const locationParts = [warehouse?.city, warehouse?.state].filter(Boolean);
  const locationText =
    locationParts.length > 0 ? locationParts.join(', ') : t.warehouses.noLocation;

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col justify-between transition-colors duration-200">
      {/* Top Navbar */}
      <header className="bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 sm:px-8 h-16 sticky top-0 z-40 shadow-2xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/employee-home" className="flex items-center gap-2.5 shrink-0">
            <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
              <img
                src="/brand/dhaanyaos-logo.png"
                alt="DhaanyaOS Logo"
                className="h-8 w-auto object-contain"
              />
            </div>
            <span className="hidden sm:inline text-sm font-extrabold tracking-tight text-[#15548A] dark:text-[#38BDF8]">
              {t.brand.name}
            </span>
          </Link>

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

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-8 py-8 sm:py-10 space-y-6">
        {/* Breadcrumb / Back Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex items-center gap-2 text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]" aria-label="Breadcrumb">
            <Link
              to="/employee-home"
              className="hover:text-[#15548A] dark:hover:text-[#38BDF8] transition-colors"
            >
              {t.employeeWarehouse.breadcrumbMyWarehouses}
            </Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-[#202B36] dark:text-[#F3F4F6] font-bold truncate max-w-[220px]">
              {warehouse?.name || '...'}
            </span>
          </nav>

          <Link
            to="/employee-home"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] hover:border-[#15548A] dark:hover:border-[#38BDF8] text-xs font-semibold text-[#202B36] dark:text-[#F3F4F6] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t.employeeWarehouse.backToMyWarehouses}</span>
          </Link>
        </div>

        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.loadingBusiness}
            </p>
          </div>
        ) : error || !warehouse ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 sm:p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h1 className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.employeeWarehouse.accessDeniedTitle}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                {error || t.employeeWarehouse.accessDeniedDesc}
              </p>
            </div>
            <Link
              to="/employee-home"
              className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{t.employeeWarehouse.backToMyWarehouses}</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Warehouse Header Card */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-xs font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                  <Hash className="w-3.5 h-3.5" />
                  <span>{warehouse.warehouseCode}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{t.warehouses.statusActive}</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200 font-medium">
                  <Package className="w-3.5 h-3.5 text-[#F4B51B]" />
                  <span>{warehouse.storageFocus || t.warehouses.generalStorage}</span>
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-3">
                <WarehouseIcon className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span>{warehouse.name}</span>
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#202B36] dark:text-[#F3F4F6]">
                  <MapPin className="w-4 h-4 text-[#258DB1]" />
                  <span>{locationText}</span>
                </span>
                {warehouse.address && <span>• {warehouse.address}</span>}
              </div>
            </section>

            {/* Assigned Commodities (Read-Only) */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.employeeWarehouse.assignedCommoditiesTitle}
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#AAB5C2]">
                      {t.employeeWarehouse.assignedCommoditiesDesc}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employeeWarehouse.readOnlyBadge}
                </span>
              </div>

              {assignedCommodities.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {assignedCommodities.map((comm) => (
                    <span
                      key={comm.commodityId}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-xs sm:text-sm font-semibold text-[#202B36] dark:text-[#F3F4F6]"
                    >
                      <Package className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                      <span>{comm.name}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm italic text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employeeWarehouse.noCommoditiesAssigned}
                </p>
              )}
            </section>

            {/* Inventory Overview Foundation */}
            <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                    <Boxes className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    {t.employeeWarehouse.stockOverviewTitle}
                  </h2>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300">
                  {t.employeeWarehouse.stockNotActivatedBadge}
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs sm:text-sm text-[#15548A] dark:text-sky-300 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#258DB1] shrink-0 mt-0.5" />
                <span>{t.employeeWarehouse.stockNotActivatedNotice}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  t.employeeWarehouse.metricTotalStock,
                  t.employeeWarehouse.metricCommodityStock,
                  t.employeeWarehouse.metricRecentInward,
                  t.employeeWarehouse.metricRecentOutward,
                ].map((metricLabel) => (
                  <div
                    key={metricLabel}
                    className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-1.5"
                  >
                    <p className="text-xs font-semibold text-[#64748B] dark:text-[#AAB5C2]">
                      {metricLabel}
                    </p>
                    <p className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      —
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
                      {t.employeeWarehouse.metricNotActivatedValue}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Inward & Outward Operations Placeholders */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                      <ArrowDownToLine className="w-5 h-5" />
                    </div>
                    <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.employeeWarehouse.inwardTitle}
                    </h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeeWarehouse.comingSoonBadge}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                  {t.employeeWarehouse.inwardDesc}
                </p>
              </section>

              <section className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-[#F4B51B]">
                      <ArrowUpFromLine className="w-5 h-5" />
                    </div>
                    <h2 className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                      {t.employeeWarehouse.outwardTitle}
                    </h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employeeWarehouse.comingSoonBadge}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                  {t.employeeWarehouse.outwardDesc}
                </p>
              </section>
            </div>
          </div>
        )}
      </main>

      <footer className="border-t border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] py-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2]">
        <p>{t.footer.copyright}</p>
      </footer>
    </div>
  );
};
