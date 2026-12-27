import React, { useEffect, useId, useState } from 'react';
import {
  ShieldAlert,
  Loader2,
  CheckCircle2,
  MessageSquarePlus,
  X,
  Clock,
  ShieldOff,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { useTranslation } from '../i18n/LanguageContext';
import { FloatingModalPortal } from './FloatingModalPortal';
import { FloatingSelect } from './FloatingSelect';
import {
  getOwnerSupportConsent,
  grantOwnerSupportConsent,
  revokeOwnerSupportConsent,
  submitClientFeedback,
  SupportConsentGrant,
} from '../lib/adminApi';
import { notifyOwnerConsentChanged } from '../lib/supportMode';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Owner-controlled 2-hour read-only diagnostic support inspection grant modal
 * (IT Act Sec 43 & DPDP Purpose Limitation compliance).
 */
export const SupportConsentModal: React.FC<ModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const titleId = useId();
  const [grant, setGrant] = useState<SupportConsentGrant | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    getOwnerSupportConsent()
      .then((res) => setGrant(res.activeGrant))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load support consent status.'))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const handleGrant = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await grantOwnerSupportConsent({
        reason: reason.trim() || undefined,
        durationHours: 2,
      });
      setGrant(res.activeGrant);
      setReason('');
      notifyOwnerConsentChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable support inspection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await revokeOwnerSupportConsent();
      setGrant(null);
      notifyOwnerConsentChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke support inspection.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FloatingModalPortal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="z-[110] bg-slate-900/35 dark:bg-slate-950/60 backdrop-blur-[3px] overscroll-contain"
      panelClassName="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_22px_54px_-10px_rgba(21,84,138,0.28)] dark:border-[#383F4B] dark:bg-[#181B20]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
        <div className="min-w-0">
          <div className="mb-1 h-1 w-7 rounded-full bg-[#F4B51B]" />
          <h2 id={titleId} className="text-sm sm:text-base font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
            DhaanyaOS Support Inspection
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.workspace.closeDialog}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 overflow-y-auto p-5 text-xs sm:text-sm text-[#334155] dark:text-[#D1D5DB]">
        <p className="leading-relaxed">
          By default, DhaanyaOS support operators cannot view your business setup. Enable this toggle to
          grant temporary <strong>2-hour read-only</strong> diagnostic visibility (stock ledgers remain
          strictly read-only and uneditable).
        </p>

        {error && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </p>
        )}

        {loading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-[#64748B]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Checking current consent status...</span>
          </div>
        ) : grant ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/25 space-y-2">
            <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <span>Support Inspection Active</span>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300">
              <Clock className="h-3.5 w-3.5" />
              <span>Expires at: {new Date(grant.expires_at).toLocaleString()}</span>
            </p>
            {grant.reason && (
              <p className="text-xs text-[#475569] dark:text-[#D1D5DB]">Reason: {grant.reason}</p>
            )}
            <button
              type="button"
              onClick={() => void handleRevoke()}
              disabled={submitting}
              className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-800 dark:bg-[#13161B] dark:text-red-300"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldOff className="h-3.5 w-3.5" />}
              <span>Revoke Access Immediately</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1 text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">
              <span>Optional Issue / Reason Note</span>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Please check warehouse setup or employee invite"
                className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs text-[#202B36] focus:border-[#15548A] focus:outline-hidden dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleGrant()}
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#10426e] disabled:opacity-60 dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldAlert className="h-4 w-4" />}
              <span>Grant 2-Hour Read-Only Support Access</span>
            </button>
          </div>
        )}
      </div>
    </FloatingModalPortal>
  );
};

/**
 * In-app bug/feedback modal available to Owner and Employee accounts during testing & rollout.
 */
export const ClientFeedbackModal: React.FC<ModalProps> = ({ isOpen, onClose }) => {
  const { theme } = useTheme();
  const { language, t } = useTranslation();
  const location = useLocation();
  const titleId = useId();

  const [category, setCategory] = useState<'BUG' | 'FEATURE' | 'UX' | 'OTHER'>('BUG');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSubmitted(false);
    setError(null);
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 3) {
      setError('Please describe the issue or suggestion (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await submitClientFeedback({
        category,
        message: message.trim(),
        route: location.pathname,
        appVersion: '1.1.0',
        language,
        theme,
        viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : undefined,
      });
      setSubmitted(true);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FloatingModalPortal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="z-[110] bg-slate-900/35 dark:bg-slate-950/60 backdrop-blur-[3px] overscroll-contain"
      panelClassName="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_22px_54px_-10px_rgba(21,84,138,0.28)] dark:border-[#383F4B] dark:bg-[#181B20]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
        <div className="min-w-0">
          <div className="mb-1 h-1 w-7 rounded-full bg-[#F4B51B]" />
          <h2 id={titleId} className="text-sm sm:text-base font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
            Send Feedback / Report Issue
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.workspace.closeDialog}
          className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5 text-xs sm:text-sm">
        {submitted ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2 dark:border-emerald-800 dark:bg-emerald-950/30">
            <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600 dark:text-emerald-400" />
            <p className="font-bold text-emerald-900 dark:text-emerald-200">
              Thank you — your report has been logged for DhaanyaOS Support!
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 inline-flex h-9 items-center justify-center rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white"
            >
              {t.workspace.okButton}
            </button>
          </div>
        ) : (
          <>
            {error && (
              <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
                {error}
              </p>
            )}

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">Category</span>
              <FloatingSelect
                ariaLabel="Feedback category"
                value={category}
                onChange={(val) => setCategory(val as 'BUG' | 'FEATURE' | 'UX' | 'OTHER')}
                options={[
                  { value: 'BUG', label: 'Bug / Something not working' },
                  { value: 'UX', label: 'Layout / Small screen UI issue' },
                  { value: 'FEATURE', label: 'Feature suggestion' },
                  { value: 'OTHER', label: 'Other' },
                ]}
                triggerClassName="h-10 rounded-xl"
              />
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#475569] dark:text-[#D1D5DB]">Details</span>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell us what happened and what you expected..."
                className="w-full rounded-xl border border-[#D7DEE7] bg-white p-3 text-xs sm:text-sm text-[#202B36] focus:border-[#15548A] focus:outline-hidden dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2]"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#10426e] disabled:opacity-60 dark:bg-[#2C313A] dark:hover:bg-[#363C47]"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageSquarePlus className="h-4 w-4" />}
              <span>Submit Feedback</span>
            </button>
          </>
        )}
      </form>
    </FloatingModalPortal>
  );
};
