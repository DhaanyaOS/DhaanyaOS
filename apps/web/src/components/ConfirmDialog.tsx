import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';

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

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const hasDescription = Boolean(message || detail);

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] touch-none overscroll-contain"
      onClick={() => {
        if (!isConfirming) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hasDescription ? descriptionId : undefined}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-[#CBD5E1] bg-white p-6 shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#475569] dark:bg-[#1F2937] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#38BDF8]/15"
      >
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#F4B51B]/45 bg-[#F4B51B]/15 text-[#9A6700] dark:border-[#F4B51B]/40 dark:bg-[#F4B51B]/15 dark:text-[#F4B51B]">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1.5 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
            <h3
              id={titleId}
              className="text-base font-extrabold leading-snug tracking-tight text-[#202B36] dark:text-[#F3F4F6]"
            >
              {title}
            </h3>
          </div>
        </div>

        {hasDescription && (
          <div id={descriptionId} className="mt-4 space-y-2.5">
            {detail && (
              <div className="rounded-xl border border-[#15548A]/20 bg-[#F7F8F7] px-3.5 py-2.5 text-sm sm:text-[15px] font-bold text-[#15548A] break-words dark:border-[#38BDF8]/25 dark:bg-[#182334] dark:text-[#38BDF8]">
                {detail}
              </div>
            )}
            {message && (
              <p className="text-xs sm:text-sm leading-relaxed text-[#64748B] dark:text-[#AAB5C2]">
                {message}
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
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[#D7DEE7] bg-white px-4 text-xs font-semibold text-[#202B36] transition-colors hover:bg-[#F7F8F7] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 disabled:opacity-50 dark:border-[#374151] dark:bg-[#182334] dark:text-[#F3F4F6] dark:hover:bg-[#1F2937] dark:focus:ring-[#258DB1]/30"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isConfirming}
            onClick={onConfirm}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15548A] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#10426e] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/40 disabled:opacity-60 dark:bg-[#258DB1] dark:hover:bg-[#1f7796] dark:focus:ring-[#38BDF8]/40"
          >
            {isConfirming && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
