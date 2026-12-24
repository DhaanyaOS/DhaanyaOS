import React from 'react';
import { createPortal } from 'react-dom';
import { MODAL_EXIT_MS, useAnimatedPresence } from '../hooks/useAnimatedPresence';

interface FloatingModalPortalProps {
  isOpen: boolean;
  onClose?: () => void;
  disableBackdropClose?: boolean;
  backdropClassName?: string;
  panelClassName: string;
  role?: 'dialog' | 'alertdialog';
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  children: React.ReactNode;
}

/**
 * Shared portal modal container providing consistent backdrop fade and
 * GPU-accelerated fly-in / fly-out animations across all DhaanyaOS floating dialogs.
 */
export const FloatingModalPortal: React.FC<FloatingModalPortalProps> = ({
  isOpen,
  onClose,
  disableBackdropClose = false,
  backdropClassName = 'z-[90] bg-slate-900/35 dark:bg-slate-950/55 backdrop-blur-[3px] overscroll-contain',
  panelClassName,
  role = 'dialog',
  ariaLabelledBy,
  ariaDescribedBy,
  children,
}) => {
  const { shouldRender, isClosing } = useAnimatedPresence(isOpen, MODAL_EXIT_MS);

  if (!shouldRender || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className={`fixed inset-0 flex items-center justify-center p-4 ${backdropClassName} ${
        isClosing ? 'dhaanya-backdrop-out' : 'dhaanya-backdrop-in'
      }`}
      onClick={() => {
        if (!isClosing && !disableBackdropClose && onClose) {
          onClose();
        }
      }}
    >
      <div
        role={role}
        aria-modal="true"
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        onClick={(event) => event.stopPropagation()}
        className={`${panelClassName} ${
          isClosing ? 'dhaanya-modal-out pointer-events-none' : 'dhaanya-modal-in'
        }`}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};
