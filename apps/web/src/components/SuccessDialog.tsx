import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { useActiveSnapshot } from '../hooks/useAnimatedPresence';
import { FloatingModalPortal } from './FloatingModalPortal';

interface SuccessDialogProps {
  isOpen: boolean;
  title?: string;
  message: string | null;
  detail?: string | null;
  summary?: React.ReactNode;
  tone?: 'success' | 'warning' | 'danger';
  okLabel?: string;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  closeLabel?: string;
  onClose: () => void;
}

/**
 * Centered floating confirmation modal styled with DhaanyaOS theme tokens,
 * clean emerald confirmation cue, optional highlight code (e.g. STK-000019),
 * and keyboard Escape / backdrop dismiss support.
 */
export const SuccessDialog: React.FC<SuccessDialogProps> = ({
  isOpen,
  title,
  message,
  detail,
  summary,
  tone = 'success',
  okLabel,
  secondaryActionLabel,
  onSecondaryAction,
  closeLabel,
  onClose,
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const descriptionId = useId();
  const okButtonRef = useRef<HTMLButtonElement | null>(null);
  const effectiveOpen = Boolean(isOpen && message);
  const snapshot = useActiveSnapshot(
    {
      title,
      message,
      detail,
      summary,
      tone,
      okLabel,
      secondaryActionLabel,
      onSecondaryAction,
      closeLabel,
    },
    effectiveOpen
  );

  const activeTone = snapshot?.tone ?? tone;
  const resolvedTitle = snapshot?.title || t.workspace.confirmationTitle;
  const resolvedOkLabel = snapshot?.okLabel || t.workspace.okButton;
  const resolvedCloseLabel = snapshot?.closeLabel || t.workspace.closeDialog;
  const activeMessage = snapshot?.message || '';
  const activeDetail = snapshot?.detail;
  const activeSummary = snapshot?.summary;
  const activeSecondaryLabel = snapshot?.secondaryActionLabel;
  const activeSecondaryAction = snapshot?.onSecondaryAction;

  const toneStyles =
    activeTone === 'danger'
      ? {
          iconWrap:
            'border-red-200 bg-red-50 text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300',
          bar: 'bg-red-600 dark:bg-red-500',
          Icon: XCircle,
        }
      : activeTone === 'warning'
        ? {
            iconWrap:
              'border-[#F4B51B]/45 bg-[#F4B51B]/15 text-[#9A6700] dark:border-[#B8892D]/40 dark:bg-[#C99738]/15 dark:text-[#F4C452]',
            bar: 'bg-[#F4B51B]',
            Icon: AlertTriangle,
          }
        : {
            iconWrap:
              'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300',
            bar: 'bg-emerald-600 dark:bg-emerald-500',
            Icon: CheckCircle2,
          };
  const ToneIcon = toneStyles.Icon;

  useEffect(() => {
    if (!effectiveOpen) return;

    okButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [effectiveOpen, onClose]);

  return (
    <FloatingModalPortal
      isOpen={effectiveOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      ariaDescribedBy={descriptionId}
      backdropClassName="z-[120] bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] touch-none overscroll-contain"
      panelClassName={`w-full ${activeSummary ? 'max-w-lg' : 'max-w-md'} rounded-2xl border border-[#CBD5E1] bg-white p-6 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${toneStyles.iconWrap}`}>
            <ToneIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`mb-1.5 h-1 w-7 rounded-full ${toneStyles.bar}`} aria-hidden="true" />
            <h3
              id={titleId}
              className="text-base font-extrabold leading-snug tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
            >
              {resolvedTitle}
            </h3>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={resolvedCloseLabel}
          title={resolvedCloseLabel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div id={descriptionId} className="mt-4 space-y-3">
        <p className="text-sm font-medium leading-relaxed text-[#334155] dark:text-[#D1D5DB]">
          {activeMessage}
        </p>
        {activeDetail ? (
          <div className="inline-flex items-center rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 font-mono text-sm font-bold text-emerald-800 break-words dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200">
            {activeDetail}
          </div>
        ) : null}
        {activeSummary ? (
          <div className="max-h-[48dvh] overflow-y-auto overscroll-contain dashboard-scrollbar">
            {activeSummary}
          </div>
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
        {activeSecondaryLabel && activeSecondaryAction ? (
          <button
            type="button"
            onClick={activeSecondaryAction}
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#CBD5E1] bg-white px-4 text-xs font-bold text-[#15548A] shadow-xs transition-colors hover:border-[#15548A] hover:bg-[#F7F8F7] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#383F4B] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:hover:border-[#525B6B] dark:hover:bg-[#1E2229] dark:focus:ring-[#4B5563]/40"
          >
            {activeSecondaryLabel}
          </button>
        ) : null}
        <button
          ref={okButtonRef}
          type="button"
          onClick={onClose}
          className="inline-flex min-h-10 min-w-24 items-center justify-center rounded-xl bg-[#15548A] px-5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#10426e] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 dark:bg-[#2C313A] dark:hover:bg-[#363C47] dark:focus:ring-[#4B5563]/40"
        >
          {resolvedOkLabel}
        </button>
      </div>
    </FloatingModalPortal>
  );
};
