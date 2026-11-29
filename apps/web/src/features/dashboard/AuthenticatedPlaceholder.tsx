import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LogOut,
  CheckCircle2,
  ShieldCheck,
  Building2,
  Factory,
  TrendingUp,
  Layers,
  Globe,
  Crown,
  Key,
  User,
  Loader2,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { getCurrentBusiness, BusinessData } from '../../lib/api';

export const AuthenticatedPlaceholder: React.FC = () => {
  const { user, signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isLoading, setIsLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadBusinessData() {
      try {
        const result = await getCurrentBusiness();
        if (!isMounted) return;

        if (!result?.hasBusiness || !result.business) {
          // If authenticated user does not have a business yet, redirect to onboarding
          navigate('/onboarding', { replace: true });
          return;
        }

        setBusiness(result.business);
      } catch (err) {
        if (!isMounted) return;
        console.error('[Workspace] Error loading business info:', err);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load business identity from API.'
        );
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadBusinessData();

    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
  };

  const getBusinessTypeIcon = (type?: string) => {
    switch (type) {
      case 'DAL_MILL':
        return <Factory className="w-5 h-5 text-[#15548A] dark:text-[#38BDF8]" />;
      case 'TRADING':
        return <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />;
      case 'BOTH':
      default:
        return <Layers className="w-5 h-5 text-[#F4B51B]" />;
    }
  };

  const getBusinessTypeLabel = (type?: string) => {
    switch (type) {
      case 'DAL_MILL':
        return t.onboarding.types.dalMill;
      case 'TRADING':
        return t.onboarding.types.trading;
      case 'BOTH':
      default:
        return t.onboarding.types.both;
    }
  };

  const getLanguageLabel = (lang?: string) => {
    if (lang === 'hi') return t.language.hi;
    if (lang === 'mr') return t.language.mr;
    return t.language.en;
  };

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col justify-between transition-colors duration-200">
      {/* Top Navigation Bar */}
      <header className="bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 sm:px-8 py-3.5 sticky top-0 z-40 shadow-2xs">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          {/* Brand Logo & Tagline */}
          <div className="flex items-center gap-3">
            <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
              <img
                src="/brand/dhaanyaos-logo.png"
                alt="DhaanyaOS Logo"
                className="h-9 w-auto object-contain"
              />
            </div>
            <div className="hidden sm:block">
              <span className="text-[10px] font-bold tracking-widest text-[#15548A] dark:text-[#38BDF8] uppercase">
                {t.brand.tagline}
              </span>
            </div>
          </div>

          {/* Controls: Language, Theme, and Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3">
            <LanguageSelector />
            <ThemeToggle />
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#258DB1]/20 dark:hover:bg-[#258DB1]/30 text-[#15548A] dark:text-[#38BDF8] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50"
              title={t.dashboard.signOutButton}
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
        </div>
      </header>

      {/* Main Workspace Area */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 flex-1 flex flex-col justify-center w-full">
        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs text-center flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.workspace.loadingBusiness}
            </p>
          </div>
        ) : error ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-8 shadow-xs">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm text-red-800 dark:text-red-200">
                  {t.onboarding.errorTitle}
                </p>
                <p className="mt-1">{error}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-10 shadow-xs transition-colors duration-200 space-y-8">
            {/* Header badges & business identity */}
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {/* Owner Role Badge */}
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                  <Crown className="w-3.5 h-3.5 text-[#F4B51B]" />
                  <span>{business?.role || t.workspace.ownerBadge}</span>
                </div>

                {/* Active Enterprise Badge */}
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{t.workspace.statusActive}</span>
                </div>

                {/* Security RLS Badge */}
                <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-950/40 text-[#15548A] dark:text-[#38BDF8] border border-blue-200 dark:border-blue-900/50">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#258DB1]" />
                  <span>Tenant Isolated</span>
                </div>
              </div>

              {/* Large Business Title */}
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-3">
                <Building2 className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8] shrink-0" />
                <span>{business?.name}</span>
              </h1>
              <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                {t.workspace.welcomePrefix}{' '}
                <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                  {user?.user_metadata?.full_name || user?.email}
                </span>{' '}
                — {t.workspace.shellTitle}
              </p>
            </div>

            {/* Core Business Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Card 1: Business Type */}
              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  {getBusinessTypeIcon(business?.businessType)}
                  <span>{t.workspace.businessType}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {getBusinessTypeLabel(business?.businessType)}
                </p>
              </div>

              {/* Card 2: Default Business Language */}
              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  <Globe className="w-5 h-5 text-[#258DB1]" />
                  <span>{t.workspace.defaultLanguage}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {getLanguageLabel(business?.defaultLanguage)}
                </p>
              </div>

              {/* Card 3: Membership Role */}
              <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] mb-1.5">
                  <Crown className="w-5 h-5 text-[#F4B51B]" />
                  <span>{t.workspace.role}</span>
                </div>
                <p className="text-base font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {business?.role || 'OWNER'}
                </p>
              </div>
            </div>

            {/* Authenticated Context Breakdown */}
            <div className="p-5 bg-[#F7F8F7] dark:bg-[#182334] rounded-xl border border-[#E5E9EF] dark:border-[#374151] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                <div className="flex items-center gap-2">
                  <User className="w-4 h-4 text-[#15548A] dark:text-[#258DB1]" />
                  <span className="font-semibold uppercase tracking-wider">{t.dashboard.signedInAs}</span>
                </div>
                <span className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6] font-mono break-all">
                  {user?.email}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs text-[#64748B] dark:text-[#AAB5C2]">
                <div className="flex items-center gap-2">
                  <Key className="w-4 h-4 text-[#15548A] dark:text-[#258DB1]" />
                  <span className="font-semibold uppercase tracking-wider">{t.workspace.businessId}</span>
                </div>
                <span className="text-xs font-mono text-[#64748B] dark:text-[#AAB5C2] bg-white dark:bg-[#1F2937] px-2 py-0.5 rounded border border-[#E5E9EF] dark:border-[#374151] break-all">
                  {business?.id}
                </span>
              </div>
            </div>

            {/* Scope / Shell Information Notice */}
            <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-[#258DB1] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-sm text-[#15548A] dark:text-[#38BDF8]">
                  {t.workspace.setupComplete}
                </p>
                <p className="leading-relaxed">
                  {t.workspace.setupNotice}
                </p>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] py-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2] transition-colors duration-200">
        <p>{t.footer.copyright}</p>
      </footer>
    </div>
  );
};
