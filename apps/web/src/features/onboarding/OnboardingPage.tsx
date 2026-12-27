import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Factory,
  TrendingUp,
  Layers,
  Globe,
  Loader2,
  AlertTriangle,
  ArrowRight,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { SystemStatusBadge } from '../../components/SystemStatusBadge';
import { BrandLogo } from '../../components/BrandLogo';
import { FormInput } from '../../components/FormInput';
import { LegalComplianceLink } from '../../components/LegalComplianceModal';
import { WorkspaceLoadingScreen } from '../../components/ShimmerSkeletons';
import {
  BusinessType,
  BusinessLanguage,
  getCurrentBusiness,
  getPlatformNotice,
  createBusiness,
} from '../../lib/api';
import { getRoleHomeRoute } from '../../lib/routes';
import { markOwnerDashboardNoticePending } from '../../lib/ownerDashboardNotice';

export const OnboardingPage: React.FC = () => {
  const { user, signOut } = useAuth();
  const { t, language, refreshLanguagePreference } = useTranslation();
  const navigate = useNavigate();

  // Pre-check: Does user already have an active business?
  const [isCheckingMembership, setIsCheckingMembership] = useState(true);

  // Form State
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('DAL_MILL');
  const [defaultLanguage, setDefaultLanguage] = useState<BusinessLanguage>(
    (language as BusinessLanguage) || 'en'
  );

  // Validation & Submission State
  const [onboardingCode, setOnboardingCode] = useState('');
  const [requireOnboardingCode, setRequireOnboardingCode] = useState(false);
  const [errors, setErrors] = useState<{ businessName?: string; onboardingCode?: string }>({});
  const [touched, setTouched] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Synchronize initial default business language with the active UI language
  useEffect(() => {
    if (language === 'en' || language === 'hi' || language === 'mr') {
      setDefaultLanguage(language);
    }
  }, [language]);

  // Check if the user already has an active business membership on load
  useEffect(() => {
    let isMounted = true;

    async function checkExistingBusiness() {
      try {
        const [result, notice] = await Promise.all([
          getCurrentBusiness(),
          getPlatformNotice().catch(() => null),
        ]);
        if (!isMounted) return;

        if (result?.platformAdmin?.role) {
          navigate(getRoleHomeRoute(result.platformAdmin.role), { replace: true });
          return;
        }

        if (result?.hasBusiness) {
          // User already belongs to a business; route to role workspace shell
          navigate(getRoleHomeRoute(result.business?.role), { replace: true });
          return;
        }

        if (notice?.onboardingGate?.requireCode) {
          setRequireOnboardingCode(true);
          const prefill =
            (typeof user?.user_metadata?.onboarding_code === 'string' &&
              user.user_metadata.onboarding_code.trim()) ||
            (() => {
              try {
                return window.sessionStorage.getItem('dhaanyaos_verified_onboarding_code') || '';
              } catch {
                return '';
              }
            })();
          if (prefill) {
            setOnboardingCode(prefill.toUpperCase());
          }
        }
      } catch (err) {
        console.warn('[Onboarding] Notice during existing business check:', err);
      } finally {
        if (isMounted) {
          setIsCheckingMembership(false);
        }
      }
    }

    checkExistingBusiness();

    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const handleSignOut = async () => {
    setIsSigningOut(true);
    await signOut();
    setIsSigningOut(false);
  };

  const validate = (): boolean => {
    const trimmed = businessName.trim();
    if (!trimmed) {
      setErrors({ businessName: t.validation.businessNameRequired });
      return false;
    }
    if (trimmed.length < 2) {
      setErrors({ businessName: t.validation.businessNameMinLength });
      return false;
    }
    if (requireOnboardingCode && onboardingCode.trim().length < 4) {
      setErrors({ onboardingCode: 'Please enter the invite onboarding code provided by DhaanyaOS.' });
      return false;
    }
    setErrors({});
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setTouched(true);
    setServerError(null);

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);

    try {
      await createBusiness({
        name: businessName.trim(),
        businessType,
        defaultLanguage,
        ...(onboardingCode.trim() ? { onboardingCode: onboardingCode.trim().toUpperCase() } : {}),
      });

      try {
        window.sessionStorage.removeItem('dhaanyaos_verified_onboarding_code');
      } catch {
        // Ignore storage errors
      }

      if (user?.id) {
        markOwnerDashboardNoticePending(user.id);
      }

      await refreshLanguagePreference();

      // Navigate to owner dashboard workspace shell upon successful creation
      navigate(getRoleHomeRoute('OWNER'), { replace: true });
    } catch (err) {
      setIsSubmitting(false);
      const message = err instanceof Error ? err.message : t.auth.genericError;
      setServerError(message);
    }
  };

  if (isCheckingMembership) {
    return <WorkspaceLoadingScreen label={t.workspace.loadingBusiness} />;
  }

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] text-[#202B36] dark:text-[#ECEEF2] flex flex-col justify-between transition-colors duration-200">
      {/* Top Header */}
      <header className="bg-white dark:bg-[#181B20] border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 sm:px-8 py-3.5 sticky top-0 z-40 shadow-2xs">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          {/* Brand Logo */}
          <div className="flex items-center gap-3">
            <BrandLogo
              imgClassName="h-9 w-auto object-contain"
              showWordmark
              wordmarkClassName="text-base font-black tracking-[-0.025em] text-[#15548A] dark:text-white leading-none select-none"
            />
            <div className="hidden sm:block pl-2 border-l border-[#E5E9EF] dark:border-[#2A2F38]">
              <span className="text-[10px] font-bold tracking-widest text-[#15548A] dark:text-[#E5E7EB] uppercase">
                {t.brand.tagline}
              </span>
            </div>
          </div>

          {/* Controls: System Status, Language, Theme, and Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3">
            <SystemStatusBadge />
            <LanguageSelector />
            <ThemeToggle />
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#15548A]/10 hover:bg-[#15548A]/20 dark:bg-[#2A2F38] dark:hover:bg-[#343A46] text-[#15548A] dark:text-[#E5E7EB] transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50"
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

      {/* Main Form Container */}
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 flex-1 flex flex-col justify-center w-full">
        <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-10 shadow-xs transition-colors duration-200">
          {/* Header */}
          <div className="mb-6">
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-3" />
            <div className="flex items-center gap-2 mb-1.5">
              <span className="text-[11px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#15548A]/10 dark:bg-[#2A2F38] text-[#15548A] dark:text-[#E5E7EB] uppercase">
                Step 1 of 1 • Business Identity
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] tracking-tight">
              {t.onboarding.title}
            </h1>
            <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
              {t.onboarding.subtitle}
            </p>
          </div>

          {/* Server Error Alert */}
          {serverError && (
            <div
              className="mb-6 p-4 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-3 animate-in fade-in duration-200"
              role="alert"
            >
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-red-800 dark:text-red-200">
                  {t.onboarding.errorTitle}
                </p>
                <p className="mt-0.5">{serverError}</p>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            {/* 1. Business Name */}
            <div>
              <FormInput
                id="business-name-input"
                label={t.onboarding.businessNameLabel}
                type="text"
                value={businessName}
                disabled={isSubmitting}
                placeholder={t.onboarding.businessNamePlaceholder}
                error={touched ? errors.businessName : undefined}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  setServerError(null);
                  if (touched) {
                    if (!e.target.value.trim()) {
                      setErrors({ businessName: t.validation.businessNameRequired });
                    } else if (e.target.value.trim().length < 2) {
                      setErrors({ businessName: t.validation.businessNameMinLength });
                    } else {
                      setErrors({});
                    }
                  }
                }}
                onBlur={() => {
                  setTouched(true);
                  validate();
                }}
                leftIcon={<Building2 className="w-4 h-4" />}
              />
            </div>

            {/* 2. Business Type Selector */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202B36] dark:text-[#ECEEF2]">
                {t.onboarding.businessTypeLabel}
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* DAL_MILL */}
                <button
                  type="button"
                  onClick={() => setBusinessType('DAL_MILL')}
                  disabled={isSubmitting}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all duration-150 ${
                    businessType === 'DAL_MILL'
                      ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A]/5 dark:bg-[#4B5563]/10 ring-2 ring-[#15548A]/20 dark:ring-[#4B5563]/20'
                      : 'border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className="p-2 rounded-lg bg-[#15548A]/10 dark:bg-[#4B5563]/15 text-[#15548A] dark:text-[#E5E7EB]">
                      <Factory className="w-5 h-5" />
                    </div>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                        businessType === 'DAL_MILL'
                          ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A] dark:bg-[#4B5563]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {businessType === 'DAL_MILL' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white dark:bg-[#0F1115]" />
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] block">
                      {t.onboarding.types.dalMill}
                    </span>
                    <span className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-0.5 line-clamp-2 block leading-snug">
                      {t.onboarding.types.dalMillDesc}
                    </span>
                  </div>
                </button>

                {/* TRADING */}
                <button
                  type="button"
                  onClick={() => setBusinessType('TRADING')}
                  disabled={isSubmitting}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all duration-150 ${
                    businessType === 'TRADING'
                      ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A]/5 dark:bg-[#4B5563]/10 ring-2 ring-[#15548A]/20 dark:ring-[#4B5563]/20'
                      : 'border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400">
                      <TrendingUp className="w-5 h-5" />
                    </div>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                        businessType === 'TRADING'
                          ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A] dark:bg-[#4B5563]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {businessType === 'TRADING' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white dark:bg-[#0F1115]" />
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] block">
                      {t.onboarding.types.trading}
                    </span>
                    <span className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-0.5 line-clamp-2 block leading-snug">
                      {t.onboarding.types.tradingDesc}
                    </span>
                  </div>
                </button>

                {/* BOTH */}
                <button
                  type="button"
                  onClick={() => setBusinessType('BOTH')}
                  disabled={isSubmitting}
                  className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all duration-150 ${
                    businessType === 'BOTH'
                      ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A]/5 dark:bg-[#4B5563]/10 ring-2 ring-[#15548A]/20 dark:ring-[#4B5563]/20'
                      : 'border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#13161B] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between w-full mb-2">
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-[#F4B51B]">
                      <Layers className="w-5 h-5" />
                    </div>
                    <span
                      className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                        businessType === 'BOTH'
                          ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A] dark:bg-[#4B5563]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {businessType === 'BOTH' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white dark:bg-[#0F1115]" />
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-sm font-bold text-[#202B36] dark:text-[#ECEEF2] block">
                      {t.onboarding.types.both}
                    </span>
                    <span className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-0.5 line-clamp-2 block leading-snug">
                      {t.onboarding.types.bothDesc}
                    </span>
                  </div>
                </button>
              </div>
            </div>

            {/* 3. Default Business Language */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#202B36] dark:text-[#ECEEF2]">
                {t.onboarding.defaultLanguageLabel}
              </label>

              <div className="grid grid-cols-3 gap-3">
                {(['en', 'hi', 'mr'] as BusinessLanguage[]).map((lang) => {
                  const isSelected = defaultLanguage === lang;
                  const label = t.language[lang];
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setDefaultLanguage(lang)}
                      disabled={isSubmitting}
                      className={`py-2.5 px-3 rounded-xl border text-center text-xs font-bold transition-all duration-150 flex items-center justify-center gap-1.5 ${
                        isSelected
                          ? 'border-[#15548A] dark:border-[#4B5563] bg-[#15548A] dark:bg-[#2C313A] text-white shadow-xs'
                          : 'border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B] text-[#202B36] dark:text-[#ECEEF2] hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5 opacity-80" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF] mt-1">
                {t.onboarding.defaultLanguageHelp}
              </p>
            </div>

            {requireOnboardingCode && (
              <FormInput
                id="onboarding-code"
                label="Business Onboarding Code"
                type="text"
                value={onboardingCode}
                onChange={(e) => setOnboardingCode(e.target.value.toUpperCase())}
                placeholder="e.g., MILL-PILOT-01"
                disabled={isSubmitting}
                error={errors.onboardingCode}
              />
            )}

            {/* Scope reminder notice */}
            <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-[#258DB1] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Warehouses, milling yields, and staff permissions will be configured in subsequent modules once your business profile is initialized.
              </p>
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-[#15548A] hover:bg-[#10426e] active:bg-[#0c3356] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-sm shadow-sm transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed group"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>{t.onboarding.submitting}</span>
                  </>
                ) : (
                  <>
                    <span>{t.onboarding.submitButton}</span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </>
                )}
              </button>
            </div>
          </form>

          <div className="mt-5 pt-4 border-t border-[#E5E9EF] dark:border-[#2A2F38] text-center">
            <LegalComplianceLink />
          </div>
        </div>
      </main>
    </div>
  );
};

