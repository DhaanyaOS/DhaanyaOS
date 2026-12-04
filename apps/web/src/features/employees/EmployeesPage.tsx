import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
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
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { WorkspaceLayout } from '../../components/WorkspaceLayout';
import { FormInput } from '../../components/FormInput';
import {
  getCurrentBusiness,
  createEmployeeInvitation,
  BusinessData,
  EmployeeInvitationResult,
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

  const [isLoading, setIsLoading] = useState(true);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [userRole, setUserRole] = useState<string>('OWNER');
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
  const [copied, setCopied] = useState(false);

  const loadBusinessContext = useCallback(async () => {
    try {
      setLoadError(null);
      const businessRes = await getCurrentBusiness();
      if (!businessRes?.hasBusiness || !businessRes.business) {
        navigate('/onboarding', { replace: true });
        return;
      }

      setBusiness(businessRes.business);
      const role = (businessRes.business.role || '').toUpperCase();
      if (role === 'EMPLOYEE' || (role !== 'OWNER' && role !== 'ADMIN')) {
        navigate('/employee-home', { replace: true });
        return;
      }

      setUserRole(role);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t.auth.genericError);
    } finally {
      setIsLoading(false);
    }
  }, [navigate, t.auth.genericError]);

  useEffect(() => {
    loadBusinessContext();
  }, [loadBusinessContext]);

  const canInviteEmployees =
    userRole.toUpperCase() === 'OWNER' || userRole.toUpperCase() === 'ADMIN';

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

  const openInviteDialog = () => {
    setValues({ fullName: '', phone: '' });
    setTouched({ fullName: false, phone: false });
    setErrors({});
    setSubmitError(null);
    setInviteDialogOpen(true);
  };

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

  return (
    <WorkspaceLayout businessName={business?.name}>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#F3F4F6] tracking-tight flex items-center gap-2.5">
              <Users className="w-7 h-7 text-[#15548A] dark:text-[#38BDF8]" />
              <span>{t.employees.pageTitle}</span>
            </h1>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#AAB5C2]">
              {t.employees.pageSubtitle}
            </p>
          </div>

          {canInviteEmployees && !isLoading && (
            <button
              type="button"
              onClick={openInviteDialog}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 shrink-0"
            >
              <UserPlus className="w-4 h-4" />
              <span>{t.employees.addEmployee}</span>
            </button>
          )}
        </div>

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

        {/* Loading or Empty State */}
        {isLoading ? (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-12 shadow-xs flex flex-col items-center justify-center gap-4">
            <Loader2 className="w-9 h-9 animate-spin text-[#15548A] dark:text-[#38BDF8]" />
            <p className="text-sm font-semibold text-[#64748B] dark:text-[#AAB5C2]">
              {t.employees.loadingPage}
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-10 sm:p-14 shadow-xs text-center flex flex-col items-center justify-center gap-4 transition-colors duration-200">
            <div className="w-14 h-14 rounded-2xl bg-[#15548A]/10 dark:bg-[#258DB1]/20 flex items-center justify-center text-[#15548A] dark:text-[#38BDF8]">
              <Users className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-bold text-[#202B36] dark:text-[#F3F4F6]">
                {t.employees.emptyTitle}
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#AAB5C2] leading-relaxed">
                {t.employees.emptyDesc}
              </p>
            </div>
            {canInviteEmployees ? (
              <button
                type="button"
                onClick={openInviteDialog}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all"
              >
                <UserPlus className="w-4 h-4" />
                <span>{t.employees.addEmployee}</span>
              </button>
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#AAB5C2] mt-1">
                {t.employees.onlyOwnerAdminNote}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Invite Employee Dialog */}
      {inviteDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-employee-dialog-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-7 shadow-xl transition-colors duration-200">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
                <h2
                  id="invite-employee-dialog-title"
                  className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]"
                >
                  {t.employees.dialogTitle}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employees.dialogSubtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeInviteDialog}
                disabled={isSubmitting}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334] disabled:opacity-50"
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
              <div className="p-3 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2]">
                  {t.employees.roleBadgeLabel}
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#15548A]/10 dark:bg-[#258DB1]/20 text-[#15548A] dark:text-[#38BDF8]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t.employees.roleEmployee}</span>
                </span>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeInviteDialog}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#182334] text-[#202B36] dark:text-[#F3F4F6] text-xs sm:text-sm font-semibold hover:bg-[#F7F8F7] dark:hover:bg-[#1F2937] transition-colors disabled:opacity-50"
                >
                  {t.employees.cancelButton}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm shadow-xs transition-all focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 disabled:cursor-not-allowed"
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
          </div>
        </div>
      )}

      {/* Invitation Success Dialog */}
      {invitationResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-success-dialog-title"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-7 shadow-xl transition-colors duration-200 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <h2
                    id="invite-success-dialog-title"
                    className="text-xl font-bold text-[#202B36] dark:text-[#F3F4F6]"
                  >
                    {t.employees.successTitle}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm text-[#64748B] dark:text-[#AAB5C2]">
                    {t.employees.successSubtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInvitationResult(null)}
                className="p-1.5 rounded-lg text-[#64748B] dark:text-[#AAB5C2] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]"
                aria-label={t.employees.doneButton}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Summary details */}
            <div className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8]" />
                  <span>{t.employees.employeeNameLabel}</span>
                </span>
                <span className="text-sm font-bold text-[#202B36] dark:text-[#F3F4F6]">
                  {invitationResult.fullName}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#258DB1]" />
                  <span>{t.employees.expiresAtLabel}</span>
                </span>
                <span className="font-semibold text-[#202B36] dark:text-[#F3F4F6]">
                  {formatExpiryDate(invitationResult.expiresAt)}
                </span>
              </div>

              <div className="pt-2 border-t border-[#E5E9EF] dark:border-[#374151] space-y-1.5">
                <span className="font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#AAB5C2] flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#15548A] dark:text-[#38BDF8]" />
                  <span>{t.employees.invitationLinkLabel}</span>
                </span>
                <div className="p-2.5 rounded-lg bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] font-mono text-[11px] text-[#202B36] dark:text-[#F3F4F6] break-all select-all">
                  {invitationResult.invitationUrl}
                </div>
              </div>
            </div>

            {/* Sharing & Done Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#182334] hover:border-[#15548A] dark:hover:border-[#38BDF8] text-[#202B36] dark:text-[#F3F4F6] font-semibold text-xs sm:text-sm transition-colors"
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
                    <Copy className="w-4 h-4 text-[#15548A] dark:text-[#38BDF8]" />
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
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#15548A] hover:bg-[#10426e] dark:bg-[#258DB1] dark:hover:bg-[#1f7796] text-white font-semibold text-xs sm:text-sm transition-colors"
              >
                {t.employees.doneButton}
              </button>
            </div>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
};
