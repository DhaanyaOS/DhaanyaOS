import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { POPOVER_EXIT_MS, useAnimatedPresence } from '../hooks/useAnimatedPresence';

export interface FloatingSelectOption {
  value: string;
  label: string;
}

interface FloatingSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  options: FloatingSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
}

/**
 * Themed floating dropdown menu with curved edges matching DhaanyaOS's LanguageSelector style.
 */
export const FloatingSelect: React.FC<FloatingSelectProps> = ({
  id,
  ariaLabel,
  value,
  onChange,
  options,
  placeholder,
  disabled = false,
  required = false,
  className = '',
  triggerClassName = '',
  menuClassName = '',
}) => {
  const generatedId = useId();
  const controlId = id || generatedId;
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const { shouldRender: shouldRenderMenu, isClosing: isMenuClosing } = useAnimatedPresence(
    isOpen,
    POPOVER_EXIT_MS
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const displayLabel = selectedOption?.label ?? placeholder ?? '';
  const isPlaceholder = !selectedOption && Boolean(placeholder);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;

    if (!isOpen && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setOpenUpward(spaceBelow < 240 && spaceAbove > spaceBelow);

      const spaceRight = window.innerWidth - rect.left;
      const spaceLeft = rect.right;
      setAlignRight(spaceRight < 220 && spaceLeft > spaceRight);
    }

    setIsOpen((prev) => !prev);
  };

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
        />
      )}

      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`relative flex w-full items-center justify-between gap-2 rounded-xl border border-[#D7DEE7] bg-white px-3 text-left text-sm font-medium text-[#202B36] shadow-2xs transition-all duration-150 focus:border-[#15548A] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#ECEEF2] dark:focus:border-[#38BDF8] dark:focus:ring-[#258DB1]/25 ${
          isOpen ? 'border-[#15548A] ring-2 ring-[#15548A]/20 dark:border-[#4B5563] dark:ring-[#4B5563]/25' : ''
        } ${triggerClassName}`}
      >
        <span
          className={`truncate ${
            isPlaceholder ? 'font-normal text-[#64748B] dark:text-[#9CA3AF]' : ''
          }`}
        >
          {displayLabel}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#15548A] transition-transform duration-150 dark:text-[#E5E7EB] ${
            isOpen ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
        {isOpen && (
          <span
            className="absolute -bottom-0.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-[#F4B51B]"
            aria-hidden="true"
          />
        )}
      </button>

      {shouldRenderMenu && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-50 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[#CBD5E1] bg-white p-1.5 shadow-[0_14px_34px_-6px_rgba(21,84,138,0.22),0_6px_14px_-4px_rgba(15,23,42,0.12)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_18px_38px_-6px_rgba(0,0,0,0.65),0_4px_14px_-2px_rgba(0,0,0,0.45)] dark:ring-[#4B5563]/15 ${
            openUpward ? 'bottom-full mb-2' : 'top-full mt-2'
          } ${alignRight ? 'right-0' : 'left-0'} ${
            isMenuClosing
              ? `${openUpward ? 'dhaanya-popover-up-out' : 'dhaanya-popover-down-out'} pointer-events-none`
              : openUpward
                ? 'dhaanya-popover-up-in'
                : 'dhaanya-popover-down-in'
          } ${menuClassName}`}
        >
          <div className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
            {options.map((option) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(option.value)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#4B5563]/40 ${
                    isSelected
                      ? 'bg-[#15548A] text-white shadow-2xs dark:bg-[#2C313A]'
                      : 'text-[#202B36] hover:bg-[#F7F8F7] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229]'
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#F4B51B]" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
