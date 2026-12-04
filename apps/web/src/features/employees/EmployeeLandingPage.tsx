import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  User,
  BadgeCheck,
  ShieldCheck,
  Clock,
  LogOut,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { getCurrentBusiness, BusinessData } from '../../lib/api';

export const EmployeeLandingPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setBusiness(null);
    setError(null);

    async function loadMembership() {
      if (!user?.id) return;
      try {
        const res = await getCurrentBusiness();
        if (!isMounted) return;

        if (!res?.hasBusiness || !res.business) {
          navigate('/onboarding', { replace: true });
          return;
        }

        // Owners/Admins belong on the main workspace overview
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
      } catch (err) {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : t.auth.genericError);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadMembership();

    return () => {
      isMounted = false;
    };
  }, [navigate, t.auth.genericError, user?.id]);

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
          {business?.name && (
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] min-w-0 max-w-xs">
              <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
              <span className="text-xs font-bold truncate">{business.name}</span>
            </div>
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

      <main className="flex-1 max-w-2xl mx-auto w-full px-4 sm:px-6 py-10 flex flex-col justify-center">
        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs flex flex-col items-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.loadingBusiness}
            </p>
          </div>
        ) : error ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 shadow-xs">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 mb-3">
                <BadgeCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{t.employeeHome.badge}</span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {t.employeeHome.welcomeTitle}
              </h1>
              {fullName && (
                <p className="mt-1.5 text-base font-semibold text-[#15548A] dark:text-[#38BDF8] flex items-center gap-2">
                  <User className="w-4 h-4" />
                  <span>{fullName}</span>
                </p>
              )}
              <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                {t.employeeHome.welcomeSubtitle}
              </p>
            </div>

            {/* Employee Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] block mb-1">
                  {t.employeeHome.businessNameLabel}
                </span>
                <span className="text-sm font-bold flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                  <span className="truncate">{business?.name}</span>
                </span>
              </div>

              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] block mb-1">
                  {t.employeeHome.employeeCodeLabel}
                </span>
                <span className="text-sm font-mono font-bold text-[#15548A] dark:text-[#38BDF8]">
                  {business?.employeeCode || '—'}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] block mb-1">
                  {t.employeeHome.roleLabel}
                </span>
                <span className="text-sm font-bold inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#258DB1]" />
                  <span>{business?.role || 'EMPLOYEE'}</span>
                </span>
              </div>
            </div>

            {/* Pending Warehouse Assignment Card */}
            <div className="p-5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3.5">
              <div className="p-2 rounded-lg bg-[#F4B51B]/20 text-amber-800 dark:text-[#F4B51B] shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  {t.employeeHome.pendingWarehouseTitle}
                </h2>
                <p className="text-xs text-amber-900/90 dark:text-amber-200/80 leading-relaxed">
                  {t.employeeHome.pendingWarehouseDesc}
                </p>
              </div>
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
