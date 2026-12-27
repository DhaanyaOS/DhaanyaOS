import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertTriangle,
  ArrowRight,
  MailCheck,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { FormInput } from '../../components/FormInput';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { SystemStatusBadge } from '../../components/SystemStatusBadge';
import { LegalComplianceLink } from '../../components/LegalComplianceModal';
import {
  validateRegisterForm,
  RegisterFormValues,
  RegisterFormErrors,
} from '../../lib/validation';

export const RegisterForm: React.FC = () => {
  const { t } = useTranslation();
  const { signUp, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [values, setValues] = useState<RegisterFormValues>({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<RegisterFormErrors>({});
  const [touched, setTouched] = useState<Record<keyof RegisterFormValues, boolean>>({
    fullName: false,
    email: false,
    password: false,
    confirmPassword: false,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [verificationEmailSent, setVerificationEmailSent] = useState<string | null>(null);

  const handleBlur = (field: keyof RegisterFormValues) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const currentErrors = validateRegisterForm(values, t);
    setErrors((prev) => ({
      ...prev,
      [field]: currentErrors[field],
    }));
  };

  const handleChange = (field: keyof RegisterFormValues, value: string) => {
    const updated = { ...values, [field]: value };
    setValues(updated);
    setServerError(null);

    if (touched[field]) {
      const currentErrors = validateRegisterForm(updated, t);
      setErrors((prev) => ({
        ...prev,
        [field]: currentErrors[field],
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (isLoading) return;

    setTouched({
      fullName: true,
      email: true,
      password: true,
      confirmPassword: true,
    });
    setServerError(null);

    const validationErrors = validateRegisterForm(values, t);
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    if (!isConfigured) {
      setServerError(t.auth.configMissing);
      return;
    }

    setIsLoading(true);

    try {
      const { data, error } = await signUp(
        values.email,
        values.password,
        values.fullName
      );

      if (error) {
        setIsLoading(false);
        const errMsg = error.message || '';

        if (
          errMsg.toLowerCase().includes('already registered') ||
          errMsg.toLowerCase().includes('user already exists')
        ) {
          setServerError(t.auth.userAlreadyRegistered);
        } else if (errMsg === 'SUPABASE_NOT_CONFIGURED') {
          setServerError(t.auth.configMissing);
        } else if (
          errMsg.toLowerCase().includes('rate limit') ||
          errMsg.toLowerCase().includes('over_email_send_rate_limit')
        ) {
          setServerError(t.auth.rateLimitExceeded);
        } else {
          setServerError(error.message || t.auth.genericError);
        }
        return;
      }

      setIsLoading(false);

      // Check if session was immediately established or email confirmation is required
      if (data.session) {
        navigate('/onboarding', { replace: true });
      } else {
        // Email confirmation is enabled
        setVerificationEmailSent(values.email.trim());
      }
    } catch {
      setIsLoading(false);
      setServerError(t.auth.genericError);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto flex flex-col justify-between h-full py-4">
      {/* Top action bar (desktop; mobile/medium controls live in the sticky top header) */}
      <div className="hidden lg:flex justify-end items-center gap-2 mb-6">
        <SystemStatusBadge />
        <LanguageSelector />
        <ThemeToggle />
      </div>

      {/* Main card */}
      <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
        {verificationEmailSent ? (
          /* Email Verification Sent View */
          <div className="text-center py-4 space-y-4 animate-in fade-in duration-200">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <MailCheck className="w-7 h-7" />
            </div>

            <h2 className="text-2xl font-bold tracking-tight text-[#202B36] dark:text-[#ECEEF2]">
              {t.auth.emailVerificationSentTitle}
            </h2>

            <p className="text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
              {t.auth.emailVerificationSentMessage}{' '}
              <span className="font-semibold text-[#15548A] dark:text-[#E5E7EB] break-all">
                {verificationEmailSent}
              </span>
            </p>

            <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-sky-950/30 border border-blue-100 dark:border-sky-900/40 text-xs text-[#15548A] dark:text-sky-300 text-left">
              <p className="leading-relaxed">{t.auth.emailVerificationCheckInbox}</p>
            </div>

            <div className="pt-2">
              <Link
                to="/login"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#15548A] hover:bg-[#10426e] active:bg-[#0c3356] dark:bg-[#2C313A] dark:hover:bg-[#363C47] text-white font-semibold text-sm shadow-sm transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40"
              >
                <span>{t.auth.alreadyHaveAccount}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        ) : (
          /* Standard Registration Form */
          <>
            <div className="mb-6">
              <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-3" />
              <h2 className="text-2xl font-bold tracking-tight text-[#202B36] dark:text-[#ECEEF2]">
                {t.auth.registerTitle}
              </h2>
              <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#9CA3AF] leading-relaxed">
                {t.auth.registerSubtitle}
              </p>
            </div>

            {/* Server Error Alert */}
            {serverError && (
              <div
                className="mb-5 p-4 rounded-xl bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-3 animate-in fade-in duration-200"
                role="alert"
              >
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-red-800 dark:text-red-200">
                    {serverError}
                  </p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormInput
                id="register-fullname"
                label={t.auth.fullNameLabel}
                type="text"
                autoComplete="name"
                value={values.fullName}
                disabled={isLoading}
                placeholder={t.auth.fullNamePlaceholder}
                error={touched.fullName ? errors.fullName : undefined}
                onChange={(e) => handleChange('fullName', e.target.value)}
                onBlur={() => handleBlur('fullName')}
                leftIcon={<User className="w-4 h-4" />}
              />

              <FormInput
                id="register-email"
                label={t.auth.emailLabel}
                type="email"
                autoComplete="email"
                value={values.email}
                disabled={isLoading}
                placeholder={t.auth.emailPlaceholder}
                error={touched.email ? errors.email : undefined}
                onChange={(e) => handleChange('email', e.target.value)}
                onBlur={() => handleBlur('email')}
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <FormInput
                id="register-password"
                label={t.auth.passwordLabel}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={values.password}
                disabled={isLoading}
                placeholder={t.auth.passwordPlaceholder}
                error={touched.password ? errors.password : undefined}
                onChange={(e) => handleChange('password', e.target.value)}
                onBlur={() => handleBlur('password')}
                leftIcon={<Lock className="w-4 h-4" />}
                rightAction={
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="p-1 text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2] rounded-md transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/20"
                    aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />

              <FormInput
                id="register-confirm-password"
                label={t.auth.confirmPasswordLabel}
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={values.confirmPassword}
                disabled={isLoading}
                placeholder={t.auth.confirmPasswordPlaceholder}
                error={touched.confirmPassword ? errors.confirmPassword : undefined}
                onChange={(e) => handleChange('confirmPassword', e.target.value)}
                onBlur={() => handleBlur('confirmPassword')}
                leftIcon={<Lock className="w-4 h-4" />}
                rightAction={
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="p-1 text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2] rounded-md transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/20"
                    aria-label={showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#15548A] hover:bg-[#10426e] active:bg-[#0c3356] dark:bg-[#2C313A] dark:hover:bg-[#363C47] dark:active:bg-[#1a6680] text-white font-semibold text-sm shadow-sm transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 dark:focus:ring-[#258DB1]/40 focus:ring-offset-2 dark:focus:ring-offset-[#1F2937] disabled:opacity-70 disabled:cursor-not-allowed group"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                      <span>{t.auth.signingUp}</span>
                    </>
                  ) : (
                    <>
                      <span>{t.auth.signUpButton}</span>
                      <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                    </>
                  )}
                </button>
              </div>

              <div className="mt-5 text-center pt-2 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
                <Link
                  to="/login"
                  className="text-xs font-semibold text-[#15548A] dark:text-[#E5E7EB] hover:text-[#258DB1] dark:hover:text-sky-300 transition-colors focus:outline-hidden focus:underline"
                >
                  {t.auth.alreadyHaveAccount}
                </Link>
              </div>
            </form>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="mt-8 pt-4 text-center text-xs text-[#64748B] dark:text-[#9CA3AF] space-y-1.5">
        <p>{t.footer.copyright}</p>
        <p className="text-[11px] text-[#64748B]/80 dark:text-[#9CA3AF]/80">{t.footer.securityNote}</p>
        <div>
          <LegalComplianceLink />
        </div>
      </div>
    </div>
  );
};

