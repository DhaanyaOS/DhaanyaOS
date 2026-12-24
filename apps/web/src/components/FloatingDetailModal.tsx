import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';

interface FloatingDetailModalProps {
  isOpen: boolean;
  title: string;
  closeLabel?: string;
  disableEscape?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

/**
 * Centered floating detail modal for medium and smaller screens (`< lg`),
 * styled with DhaanyaOS curved edges, elevation shadow, and minimal backdrop blur.
 */
export const FloatingDetailModal: React.FC<FloatingDetailModalProps> = ({
  isOpen,
  title,
  closeLabel,
  disableEscape = false,
  onClose,
  children,
}) => {
  const { t } = useTranslation();
  const resolvedCloseLabel = closeLabel || t.workspace.closeDialog;
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [isMobileOrMedium, setIsMobileOrMedium] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1024 : true
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 1023px)');
    const updateMatches = (event: MediaQueryList | MediaQueryListEvent) => {
      setIsMobileOrMedium(event.matches);
    };

    updateMatches(mediaQuery);
    mediaQuery.addEventListener('change', updateMatches);
    return () => mediaQuery.removeEventListener('change', updateMatches);
  }, []);

  useEffect(() => {
    if (!isOpen || !isMobileOrMedium) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disableEscape) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isMobileOrMedium, disableEscape, onClose]);

  if (!isOpen || !isMobileOrMedium || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain lg:hidden"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_20px_50px_-10px_rgba(21,84,138,0.28),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_24px_54px_-10px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
          <div className="min-w-0 space-y-1">
            <div className="h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
            <h2
              id={titleId}
              className="truncate text-sm font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
            >
              {title}
            </h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={resolvedCloseLabel}
            title={resolvedCloseLabel}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:bg-[#E5E9EF]/60 hover:text-[#202B36] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-[#ECEEF2] dark:focus:ring-[#38BDF8]/30"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};
