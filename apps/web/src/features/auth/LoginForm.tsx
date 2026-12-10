import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Mail, Phone, Lock, Eye, EyeOff, Loader2, Info, AlertTriangle, ArrowRight } from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../contexts/AuthContext';
import { FormInput } from '../../components/FormInput';
import { LanguageSelector } from '../../components/LanguageSelector';
import { ThemeToggle } from '../../components/ThemeToggle';
import { SystemStatusBadge } from '../../components/SystemStatusBadge';
import { validateLoginForm, FormErrors } from '../../lib/validation';
import { buildEmployeeAuthEmail, isValidMobileNumber } from '../../lib/phoneAuth';
import { ROUTES } from '../../lib/routes';

export const LoginForm: React.FC = () => {
  const { t } = useTranslation();
  const { signIn, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [loginMode, setLoginMode] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors & { phone?: string }>({});
  const [touched, setTouched] = useState<{ email?: boolean; phone?: boolean; password?: boolean }>({});
  const [isLoading, setIsLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showForgotNotice, setShowForgotNotice] = useState(false);

  const validatePhoneLogin = (rawPhone: string, rawPassword: string) => {
    const next: { phone?: string; password?: string } = {};
    if (!rawPhone.trim()) {
      next.phone = t.validation.phoneRequired;
    } else if (!isValidMobileNumber(rawPhone)) {
      next.phone = t.validation.phoneInvalid;
    }
    if (!rawPassword) {
      next.password = t.validation.passwordRequired;
    } else if (rawPassword.length < 6) {
      next.password = t.validation.passwordMinLength;
    }
    return next;
  };

  // Validate field on blur
  const handleBlur = (field: 'email' | 'phone' | 'password') => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    if (loginMode === 'phone') {
      const currentErrors = validatePhoneLogin(phone, password);
      setErrors((prev) => ({
        ...prev,
        [field]: currentErrors[field as 'phone' | 'password'],
      }));
    } else {
      const currentErrors = validateLoginForm({ email, password }, t);
      setErrors((prev) => ({
        ...prev,
        [field]: currentErrors[field as 'email' | 'password'],
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Prevent duplicate submissions
    if (isLoading) return;

    setTouched({ email: true, phone: true, password: true });
    setShowForgotNotice(false);
    setServerError(null);

    const validationErrors =
      loginMode === 'phone'
        ? validatePhoneLogin(phone, password)
        : validateLoginForm({ email, password }, t);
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
      const identifier =
        loginMode === 'phone' ? buildEmployeeAuthEmail(phone) : email;
      const { error } = await signIn(identifier, password);

      if (error) {
        setIsLoading(false);
        const errMsg = error.message || '';

        if (
          errMsg.toLowerCase().includes('invalid login credentials') ||
          errMsg.toLowerCase().includes('invalid_grant') ||
          errMsg.toLowerCase().includes('invalid credentials')
        ) {
          setServerError(
            loginMode === 'phone'
              ? t.auth.invalidPhoneCredentials
              : t.auth.invalidCredentials
          );
        } else if (errMsg === 'SUPABASE_NOT_CONFIGURED') {
          setServerError(t.auth.configMissing);
        } else {
          setServerError(error.message || t.auth.genericError);
        }
        return;
      }

      // Successful login: navigate to owner dashboard (redirects employees to /employee/dashboard)
      setIsLoading(false);
      navigate(ROUTES.OWNER.DASHBOARD, { replace: true });
    } catch {
      setIsLoading(false);
      setServerError(t.auth.genericError);
    }
  };

  const handleForgotPasswordClick = (e: React.MouseEvent) => {
    e.preventDefault();
    setShowForgotNotice(true);
    setServerError(null);
  };

  return (
    <div className="w-full max-w-md mx-auto flex flex-col justify-between h-full py-4">
      {/* Top action bar: System Status, Language Selector & Theme Toggle */}
      <div className="flex flex-wrap justify-end items-center gap-2 mb-6">
        <SystemStatusBadge />
        <LanguageSelector />
        <ThemeToggle />
      </div>

      {/* Main card / form container */}
      <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs transition-colors duration-200">
        {/* Header */}
        <div className="mb-6">
          <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-3" />
          <h2 className="text-2xl font-bold tracking-tight text-[#202B36] dark:text-[#F3F4F6]">
            {t.auth.welcomeBack}
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
            {t.auth.subtitle}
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

        {/* Forgot Password Notice */}
        {showForgotNotice && (
          <div
            className="mb-5 p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-[#F4B51B]/40 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-3 animate-in fade-in duration-200"
            role="status"
          >
            <Info className="w-4 h-4 text-[#F4B51B] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-900 dark:text-amber-200">
                {t.auth.forgotPassword}
              </p>
              <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                {t.auth.forgotPasswordNotice}
              </p>
            </div>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Email vs Mobile Number Toggle */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
            <button
              type="button"
              onClick={() => {
                setLoginMode('email');
                setErrors({});
                setServerError(null);
              }}
              className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                loginMode === 'email'
                  ? 'bg-white dark:bg-[#1F2937] text-[#15548A] dark:text-[#38BDF8] shadow-2xs'
                  : 'text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{t.auth.loginModeEmail}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMode('phone');
                setErrors({});
                setServerError(null);
              }}
              className={`py-1.5 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                loginMode === 'phone'
                  ? 'bg-white dark:bg-[#1F2937] text-[#15548A] dark:text-[#38BDF8] shadow-2xs'
                  : 'text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6]'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{t.auth.loginModePhone}</span>
            </button>
          </div>

          {loginMode === 'email' ? (
            <FormInput
              id="email-input"
              label={t.auth.emailLabel}
              type="email"
              autoComplete="email"
              value={email}
              disabled={isLoading}
              placeholder={t.auth.emailPlaceholder}
              error={touched.email ? errors.email : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                setServerError(null);
                if (touched.email) {
                  const currentErrors = validateLoginForm(
                    { email: e.target.value, password },
                    t
                  );
                  setErrors((prev) => ({ ...prev, email: currentErrors.email }));
                }
              }}
              onBlur={() => handleBlur('email')}
              leftIcon={<Mail className="w-4 h-4" />}
            />
          ) : (
            <FormInput
              id="phone-input"
              label={t.auth.phoneLabel}
              type="tel"
              autoComplete="tel"
              value={phone}
              disabled={isLoading}
              placeholder={t.auth.phonePlaceholder}
              error={touched.phone ? errors.phone : undefined}
              onChange={(e) => {
                setPhone(e.target.value);
                setServerError(null);
                if (touched.phone) {
                  const currentErrors = validatePhoneLogin(e.target.value, password);
                  setErrors((prev) => ({ ...prev, phone: currentErrors.phone }));
                }
              }}
              onBlur={() => handleBlur('phone')}
              leftIcon={<Phone className="w-4 h-4" />}
            />
          )}

          <FormInput
            id="password-input"
            label={t.auth.passwordLabel}
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            disabled={isLoading}
            placeholder={t.auth.passwordPlaceholder}
            error={touched.password ? errors.password : undefined}
            onChange={(e) => {
              setPassword(e.target.value);
              setServerError(null);
              if (touched.password) {
                const currentErrors = validateLoginForm(
                  { email, password: e.target.value },
                  t
                );
                setErrors((prev) => ({ ...prev, password: currentErrors.password }));
              }
            }}
            onBlur={() => handleBlur('password')}
            leftIcon={<Lock className="w-4 h-4" />}
            rightAction={
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="p-1 text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] rounded-md transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/20 dark:focus:ring-[#258DB1]/20"
                aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            }
          />

          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={handleForgotPasswordClick}
              className="text-xs font-semibold text-[#15548A] dark:text-[#258DB1] hover:text-[#258DB1] dark:hover:text-[#38BDF8] transition-colors focus:outline-hidden focus:underline"
            >
              {t.auth.forgotPassword}
            </button>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#15548A] hover:bg-[#10426e] active:bg-[#0c3356] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] dark:active:bg-[#1a6680] text-white font-semibold text-sm shadow-sm transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 dark:focus:ring-[#258DB1]/40 focus:ring-offset-2 dark:focus:ring-offset-[#1F2937] disabled:opacity-70 disabled:cursor-not-allowed group"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>{t.auth.signingIn}</span>
                </>
              ) : (
                <>
                  <span>{t.auth.signInButton}</span>
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                </>
              )}
            </button>
          </div>

          <div className="mt-5 text-center pt-2 border-t border-[#E5E9EF] dark:border-[#374151]">
            <Link
              to="/register"
              className="text-xs font-semibold text-[#15548A] dark:text-[#38BDF8] hover:text-[#258DB1] dark:hover:text-sky-300 transition-colors focus:outline-hidden focus:underline"
            >
              {t.auth.createAccountLink}
            </Link>
          </div>
        </form>
      </div>

      {/* Footer */}
      <div className="mt-8 pt-4 text-center text-xs text-[#64748B] dark:text-[#AAB5C2] space-y-1">
        <p>{t.footer.copyright}</p>
        <p className="text-[11px] text-[#64748B]/80 dark:text-[#AAB5C2]/80">{t.footer.securityNote}</p>
      </div>
    </div>
  );
};
