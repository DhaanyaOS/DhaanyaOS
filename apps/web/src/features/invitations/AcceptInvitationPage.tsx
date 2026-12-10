import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  User,
  Phone,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertTriangle,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { SystemStatusBadge } from '../../components/SystemStatusBadge';
import { FormInput } from '../../components/FormInput';
import { BrandingPanel } from '../auth/BrandingPanel';
import { isValidMobileNumber } from '../../lib/phoneAuth';
import { ROUTES } from '../../lib/routes';
import {
  verifyEmployeeInvitation,
  acceptEmployeeInvitation,
  VerifyInvitationResult,
} from '../../lib/api';

interface AcceptFormErrors {
  phone?: string;
  password?: string;
  confirmPassword?: string;
}

export const AcceptInvitationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() || '';

  const { user, signIn, signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [isVerifying, setIsVerifying] = useState(true);
  const [invitation, setInvitation] = useState<VerifyInvitationResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [touched, setTouched] = useState<{
    phone: boolean;
    password: boolean;
    confirmPassword: boolean;
  }>({
    phone: false,
    password: false,
    confirmPassword: false,
  });
  const [errors, setErrors] = useState<AcceptFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function verifyToken() {
      if (!token) {
        if (isMounted) {
          setVerifyError(t.acceptInvitation.invalidDesc);
          setIsVerifying(false);
        }
        return;
      }

      try {
        const data = await verifyEmployeeInvitation(token);
        if (!isMounted) return;
        setInvitation(data);
        if (data.hasPhone && data.phone) {
          setPhone(data.phone);
        }
      } catch (err) {
        if (!isMounted) return;
        setVerifyError(
          err instanceof Error ? err.message : t.acceptInvitation.invalidDesc
        );
      } finally {
        if (isMounted) {
          setIsVerifying(false);
        }
      }
    }

    verifyToken();

    return () => {
      isMounted = false;
    };
  }, [token, t.acceptInvitation.invalidDesc]);

  const validate = (vals: {
    phone: string;
    password: string;
    confirmPassword: string;
  }): AcceptFormErrors => {
    const next: AcceptFormErrors = {};

    if (!invitation?.hasPhone) {
      const trimmedPhone = vals.phone.trim();
      if (!trimmedPhone) {
        next.phone = t.validation.phoneRequired;
      } else if (!isValidMobileNumber(trimmedPhone)) {
        next.phone = t.validation.phoneInvalid;
      }
    }

    if (!vals.password) {
      next.password = t.validation.passwordRequired;
    } else if (vals.password.length < 6) {
      next.password = t.validation.passwordMinLength;
    }

    if (!vals.confirmPassword) {
      next.confirmPassword = t.validation.confirmPasswordRequired;
    } else if (vals.password !== vals.confirmPassword) {
      next.confirmPassword = t.validation.passwordMismatch;
    }

    return next;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !invitation) return;

    setTouched({ phone: true, password: true, confirmPassword: true });
    setSubmitError(null);

    const validationErrors = validate({ phone, password, confirmPassword });
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      // If another user is currently signed in on this browser, sign out first
      if (user) {
        await signOut();
      }

      const accepted = await acceptEmployeeInvitation({
        token,
        password,
        ...(invitation.hasPhone ? {} : { phone: phone.trim() }),
      });

      // Sign in with the newly activated employee's internal auth identity + password
      const { error: signInError } = await signIn(accepted.authEmail, password);
      if (signInError) {
        setIsSubmitting(false);
        setSubmitError(signInError.message || t.auth.genericError);
        return;
      }

      navigate(ROUTES.EMPLOYEE.DASHBOARD, { replace: true });
    } catch (err) {
      setIsSubmitting(false);
      setSubmitError(err instanceof Error ? err.message : t.auth.genericError);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col justify-between transition-colors duration-200">
      {/* Mobile Header */}
      <header className="lg:hidden w-full bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 py-3 sticky top-0 z-40 shadow-2xs">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
            <img
              src="/brand/dhaanyaos-logo.png"
              alt="DhaanyaOS Logo"
              className="h-9 w-auto object-contain"
            />
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SystemStatusBadge />
            <LanguageSelector />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row">
        <BrandingPanel />

        <section
          className="flex-1 flex flex-col justify-center px-4 sm:px-8 lg:px-12 xl:px-16 py-8 sm:py-12 bg-[#F7F8F7] dark:bg-[#111827] lg:bg-white lg:dark:bg-[#111827]"
          aria-label="Accept Employee Invitation"
        >
          <div className="w-full max-w-md mx-auto flex flex-col justify-between h-full py-4">
            <div className="hidden lg:flex justify-end items-center gap-2 mb-6">
              <SystemStatusBadge />
              <LanguageSelector />
              <ThemeToggle />
            </div>

            <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
              {isVerifying ? (
                <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="w-8 h-8 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
                  <p className="text-sm font-medium text-[#64748B] dark:text-[#AAB5C2]">
                    {t.acceptInvitation.verifying}
                  </p>
                </div>
              ) : verifyError || !invitation ? (
                <div className="py-4 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <h2 className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]">
                    {t.acceptInvitation.invalidTitle}
                  </h2>
                  <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                    {verifyError || t.acceptInvitation.invalidDesc}
                  </p>
                  <div className="pt-2">
                    <Link
                      to="/login"
                      className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-sm transition-colors"
                    >
                      <span>{t.acceptInvitation.backToLogin}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-5">
                    <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-3" />
                    <h2 className="text-2xl font-bold tracking-tight text-[#202B36] dark:text-[#F3F4F6]">
                      {t.acceptInvitation.title}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2]">
                      {t.acceptInvitation.subtitle}
                    </p>
                  </div>

                  {/* Business & Employee Summary */}
                  <div className="mb-5 p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8]" />
                        <span>{t.acceptInvitation.businessLabel}</span>
                      </span>
                      <span className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                        {invitation.businessName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-[#258DB1]" />
                        <span>{t.acceptInvitation.employeeLabel}</span>
                      </span>
                      <span className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                        {invitation.fullName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E5E9EF] dark:border-[#374151]">
                      <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2]">
                        {t.employees.roleBadgeLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                        <ShieldCheck className="w-3 h-3" />
                        <span>{invitation.invitedRole}</span>
                      </span>
                    </div>
                  </div>

                  {user && (
                    <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                      {t.acceptInvitation.alreadySignedInWarning}
                    </div>
                  )}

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
                    {/* Mobile Number: locked if supplied by owner, required input otherwise */}
                    {invitation.hasPhone ? (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold uppercase tracking-wider text-[#202B36] dark:text-[#F3F4F6]">
                          {t.acceptInvitation.phoneLabel}
                        </label>
                        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border border-[#E5E9EF] dark:border-[#374151] bg-[#F7F8F7] dark:bg-[#182334] text-sm font-mono font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                          <Phone className="w-4 h-4 text-[#64748B] shrink-0" />
                          <span>{invitation.phone}</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 ml-auto shrink-0" />
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-[#AAB5C2]">
                          {t.acceptInvitation.phoneLockedNote}
                        </p>
                      </div>
                    ) : (
                      <FormInput
                        id="accept-phone-input"
                        label={t.acceptInvitation.phoneLabel}
                        type="tel"
                        autoComplete="tel"
                        value={phone}
                        disabled={isSubmitting}
                        placeholder={t.acceptInvitation.phonePlaceholder}
                        error={touched.phone ? errors.phone : undefined}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setSubmitError(null);
                          if (touched.phone) {
                            setErrors(
                              validate({ phone: e.target.value, password, confirmPassword })
                            );
                          }
                        }}
                        onBlur={() => {
                          setTouched((prev) => ({ ...prev, phone: true }));
                          setErrors(validate({ phone, password, confirmPassword }));
                        }}
                        leftIcon={<Phone className="w-4 h-4" />}
                      />
                    )}

                    <FormInput
                      id="accept-password-input"
                      label={t.acceptInvitation.passwordLabel}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={password}
                      disabled={isSubmitting}
                      placeholder={t.acceptInvitation.passwordPlaceholder}
                      error={touched.password ? errors.password : undefined}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setSubmitError(null);
                        if (touched.password) {
                          setErrors(
                            validate({ phone, password: e.target.value, confirmPassword })
                          );
                        }
                      }}
                      onBlur={() => {
                        setTouched((prev) => ({ ...prev, password: true }));
                        setErrors(validate({ phone, password, confirmPassword }));
                      }}
                      leftIcon={<Lock className="w-4 h-4" />}
                      rightAction={
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="p-1 text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] rounded-md"
                          aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      }
                    />

                    <FormInput
                      id="accept-confirm-password-input"
                      label={t.acceptInvitation.confirmPasswordLabel}
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      disabled={isSubmitting}
                      placeholder={t.acceptInvitation.confirmPasswordPlaceholder}
                      error={touched.confirmPassword ? errors.confirmPassword : undefined}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setSubmitError(null);
                        if (touched.confirmPassword) {
                          setErrors(
                            validate({ phone, password, confirmPassword: e.target.value })
                          );
                        }
                      }}
                      onBlur={() => {
                        setTouched((prev) => ({ ...prev, confirmPassword: true }));
                        setErrors(validate({ phone, password, confirmPassword }));
                      }}
                      leftIcon={<Lock className="w-4 h-4" />}
                      rightAction={
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="p-1 text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] rounded-md"
                          aria-label={
                            showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword
                          }
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      }
                    />

                    <div className="pt-2">
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-sm shadow-sm transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-70 disabled:cursor-not-allowed group"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>{t.acceptInvitation.accepting}</span>
                          </>
                        ) : (
                          <>
                            <span>{t.acceptInvitation.acceptButton}</span>
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>

            <div className="mt-8 pt-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2] space-y-1">
              <p>{t.footer.copyright}</p>
              <p className="text-[11px] opacity-80">{t.footer.securityNote}</p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
