import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useActiveSnapshot } from '../hooks/useAnimatedPresence';
import { FloatingModalPortal } from './FloatingModalPortal';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message?: string;
  detail?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  isConfirming?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Centered floating confirmation/warning modal styled with DhaanyaOS theme tokens and minimal backdrop blur.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  detail,
  confirmLabel,
  cancelLabel,
  isConfirming = false,
  onConfirm,
  onCancel,
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const snapshot = useActiveSnapshot(
    { title, message, detail, confirmLabel, cancelLabel },
    isOpen
  );

  useEffect(() => {
    if (!isOpen) return;

    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isConfirming) {
        onCancel();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isConfirming, onCancel]);

  const activeTitle = snapshot?.title ?? title;
  const activeMessage = snapshot?.message;
  const activeDetail = snapshot?.detail;
  const activeConfirmLabel = snapshot?.confirmLabel ?? confirmLabel;
  const activeCancelLabel = snapshot?.cancelLabel ?? cancelLabel;
  const hasDescription = Boolean(activeMessage || activeDetail);

  return (
    <FloatingModalPortal
      isOpen={isOpen}
      onClose={onCancel}
      disableBackdropClose={isConfirming}
      role="alertdialog"
      ariaLabelledBy={titleId}
      ariaDescribedBy={hasDescription ? descriptionId : undefined}
      backdropClassName="z-[100] bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] touch-none overscroll-contain"
      panelClassName="w-full max-w-md rounded-2xl border border-[#CBD5E1] bg-white p-6 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15"
    >
      <div className="flex items-start gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#F4B51B]/45 bg-[#F4B51B]/15 text-[#9A6700] dark:border-[#B8892D]/40 dark:bg-[#C99738]/15 dark:text-[#D4A039]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
          <h3
            id={titleId}
            className="text-base font-extrabold leading-snug tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
          >
            {activeTitle}
          </h3>
        </div>
      </div>

      {hasDescription && (
        <div id={descriptionId} className="mt-4 space-y-2.5">
          {activeDetail && (
            <div className="rounded-xl border border-[#15548A]/20 bg-[#F7F8F7] px-3.5 py-2.5 text-sm sm:text-[15px] font-bold text-[#15548A] break-words dark:border-[#4B5563]/25 dark:bg-[#13161B] dark:text-[#E5E7EB]">
              {activeDetail}
            </div>
          )}
          {activeMessage && (
            <p className="text-xs sm:text-sm leading-relaxed text-[#64748B] dark:text-[#9CA3AF]">
              {activeMessage}
            </p>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <button
          ref={cancelButtonRef}
          type="button"
          disabled={isConfirming}
          onClick={onCancel}
          className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#D7DEE7] bg-white px-4 text-xs font-semibold text-[#202B36] transition-colors hover:bg-[#F7F8F7] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:hover:bg-[#222730] dark:focus:ring-[#4B5563]/40"
        >
          {activeCancelLabel}
        </button>
        <button
          type="button"
          disabled={isConfirming}
          onClick={onConfirm}
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15548A] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#10426e] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 dark:bg-[#2C313A] dark:hover:bg-[#363C47] dark:focus:ring-[#38BDF8]/40"
        >
          {isConfirming && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          <span>{activeConfirmLabel}</span>
        </button>
      </div>
    </FloatingModalPortal>
  );
};
