import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { POPOVER_EXIT_MS, useAnimatedPresence } from '../hooks/useAnimatedPresence';
import { FloatingSelectOption } from './FloatingSelect';
import { useTranslation } from '../i18n/LanguageContext';

export interface FloatingComboboxOption extends FloatingSelectOption {
  keywords?: string;
}

interface FloatingComboboxProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  allValue?: string;
  searchValue?: string;
  onSelectOption: (value: string) => void;
  onSearchChange?: (text: string) => void;
  options: FloatingComboboxOption[];
  placeholder?: string;
  mutedPlaceholder?: boolean;
  emptyMessage?: string;
  clearLabel?: string;
  allowClear?: boolean;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  inputClassName?: string;
  menuClassName?: string;
}

/**
 * Searchable floating combobox matching DhaanyaOS FloatingSelect styling.
 * Supports both dropdown option picking and typing words to filter options
 * (plus optional free-text search callbacks).
 */
export const FloatingCombobox: React.FC<FloatingComboboxProps> = ({
  id,
  ariaLabel,
  value,
  allValue = '',
  searchValue = '',
  onSelectOption,
  onSearchChange,
  options,
  placeholder,
  mutedPlaceholder = false,
  emptyMessage,
  clearLabel,
  allowClear = true,
  required = false,
  disabled = false,
  className = '',
  triggerClassName = '',
  inputClassName = '',
  menuClassName = '',
}) => {
  const generatedId = useId();
  const controlId = id || generatedId;
  const listboxId = `${controlId}-listbox`;
  const { t } = useTranslation();
  const resolvedEmptyMessage = emptyMessage ?? t.stockHistory.noMatchingOption;
  const resolvedClearLabel = clearLabel ?? t.datePicker.clear;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value && opt.value !== allValue) || null,
    [allValue, options, value]
  );

  const [isOpen, setIsOpen] = useState(false);
  const { shouldRender: shouldRenderMenu, isClosing: isMenuClosing } = useAnimatedPresence(
    isOpen,
    POPOVER_EXIT_MS
  );
  const [isFiltering, setIsFiltering] = useState(false);
  const [draftText, setDraftText] = useState(() => selectedOption?.label ?? searchValue ?? '');
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [openUpward, setOpenUpward] = useState(false);
  const [alignRight, setAlignRight] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync displayed input text when parent state changes externally
  useEffect(() => {
    if (selectedOption) {
      setDraftText(selectedOption.label);
      setIsFiltering(false);
    } else if (onSearchChange) {
      setDraftText(searchValue);
      if (!searchValue) {
        setIsFiltering(false);
      }
    } else if (!isOpen) {
      setDraftText('');
      setIsFiltering(false);
    }
  }, [isOpen, onSearchChange, searchValue, selectedOption]);

  const computeMenuPosition = () => {
    if (!containerRef.current || typeof window === 'undefined') return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setOpenUpward(spaceBelow < 240 && spaceAbove > spaceBelow);

    const spaceRight = window.innerWidth - rect.left;
    const spaceLeft = rect.right;
    setAlignRight(spaceRight < 220 && spaceLeft > spaceRight);
  };

  useEffect(() => {
    if (!isOpen) return;

    const closeAndRevert = () => {
      setIsOpen(false);
      setHighlightedIndex(-1);
      if (!onSearchChange) {
        setDraftText(selectedOption?.label ?? '');
        setIsFiltering(false);
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeAndRevert();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeAndRevert();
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
  }, [isOpen, onSearchChange, selectedOption]);

  const visibleOptions = useMemo(() => {
    const query = isFiltering ? draftText.trim().toLowerCase() : '';
    if (!query) return options;

    return options.filter((opt) => {
      if (opt.value === allValue) return false;
      const haystack = `${opt.label} ${opt.keywords || ''}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [allValue, draftText, isFiltering, options]);

  const openMenu = (enableFilter = false) => {
    if (disabled) return;
    computeMenuPosition();
    setIsFiltering(enableFilter);
    setHighlightedIndex(-1);
    setIsOpen(true);
  };

  const handleSelect = (option: FloatingComboboxOption) => {
    onSelectOption(option.value);
    setDraftText(option.value === allValue ? '' : option.label);
    setIsFiltering(false);
    setHighlightedIndex(-1);
    setIsOpen(false);
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = event.target.value;
    setDraftText(nextText);
    setHighlightedIndex(-1);

    if (!isOpen) {
      computeMenuPosition();
      setIsOpen(true);
    }

    if (!nextText.trim()) {
      setIsFiltering(false);
      if (onSearchChange) {
        onSelectOption(allValue);
        onSearchChange('');
      } else if (allowClear || value !== allValue) {
        if (!required) {
          onSelectOption(allValue);
        } else {
          onSelectOption('');
        }
      }
      return;
    }

    setIsFiltering(true);
    if (onSearchChange) {
      onSearchChange(nextText);
    }
  };

  const handleClear = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (disabled) return;
    setDraftText('');
    setIsFiltering(false);
    setHighlightedIndex(-1);
    onSelectOption(required ? '' : allValue);
    onSearchChange?.('');
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) {
        openMenu(Boolean(draftText.trim() && !selectedOption));
        setHighlightedIndex(0);
        return;
      }
      setHighlightedIndex((prev) =>
        visibleOptions.length === 0 ? -1 : (prev + 1) % visibleOptions.length
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        openMenu(Boolean(draftText.trim() && !selectedOption));
        setHighlightedIndex(Math.max(0, visibleOptions.length - 1));
        return;
      }
      setHighlightedIndex((prev) =>
        visibleOptions.length === 0
          ? -1
          : (prev - 1 + visibleOptions.length) % visibleOptions.length
      );
    } else if (event.key === 'Enter' && isOpen) {
      if (highlightedIndex >= 0 && visibleOptions[highlightedIndex]) {
        event.preventDefault();
        handleSelect(visibleOptions[highlightedIndex]);
      } else if (isFiltering && visibleOptions.length === 1) {
        event.preventDefault();
        handleSelect(visibleOptions[0]);
      } else {
        setIsOpen(false);
        if (!onSearchChange) {
          setDraftText(selectedOption?.label ?? '');
          setIsFiltering(false);
        }
      }
    }
  };

  const showClearButton = allowClear && !disabled && Boolean((value && value !== allValue) || draftText.trim());
  const defaultAllOption = options.find((opt) => opt.value === allValue);
  const resolvedPlaceholder = placeholder || defaultAllOption?.label || '';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => { }}
          className="pointer-events-none absolute bottom-0 left-1/2 h-px w-px opacity-0"
        />
      )}

      <div
        className={`relative flex w-full items-center rounded-xl border border-[#D7DEE7] bg-white shadow-2xs transition-all duration-150 focus-within:border-[#15548A] focus-within:ring-2 focus-within:ring-[#15548A]/20 dark:border-[#2A2F38] dark:bg-[#181B20] dark:focus-within:border-[#38BDF8] dark:focus-within:ring-[#258DB1]/25 ${isOpen
          ? 'border-[#15548A] ring-2 ring-[#15548A]/20 dark:border-[#4B5563] dark:ring-[#4B5563]/25'
          : ''
          } ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${triggerClassName}`}
      >
        <input
          ref={inputRef}
          id={controlId}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-label={ariaLabel}
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          disabled={disabled}
          value={draftText}
          placeholder={resolvedPlaceholder}
          onFocus={(event) => {
            if (selectedOption) {
              event.currentTarget.select();
            }
            openMenu(Boolean(!selectedOption && draftText.trim()));
          }}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          className={`h-full w-full min-w-0 bg-transparent pl-3 pr-1 text-sm font-medium text-[#202B36] focus:outline-hidden disabled:cursor-not-allowed dark:text-[#ECEEF2] ${mutedPlaceholder
            ? 'placeholder:font-normal placeholder:text-[#64748B] dark:placeholder:text-[#AAB5C2]'
            : 'placeholder:text-[#202B36] focus:placeholder:text-[#64748B] dark:placeholder:text-[#F3F4F6] dark:focus:placeholder:text-[#AAB5C2]'
            } ${inputClassName}`}
        />

        <div className="flex shrink-0 items-center gap-0.5 pr-2">
          {showClearButton && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={resolvedClearLabel}
              onClick={handleClear}
              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#E5E9EF]/70 hover:text-[#202B36] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={ariaLabel}
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                if (!onSearchChange) {
                  setDraftText(selectedOption?.label ?? '');
                  setIsFiltering(false);
                }
              } else {
                openMenu(false);
                inputRef.current?.focus();
              }
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#15548A] transition-transform duration-150 dark:text-[#E5E7EB]"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''
                }`}
              aria-hidden="true"
            />
          </button>
        </div>

        {isOpen && (
          <span
            className="pointer-events-none absolute -bottom-0.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-[#F4B51B]"
            aria-hidden="true"
          />
        )}
      </div>

      {shouldRenderMenu && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute z-50 min-w-full w-max max-w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[#CBD5E1] bg-white p-1.5 shadow-[0_14px_34px_-6px_rgba(21,84,138,0.22),0_6px_14px_-4px_rgba(15,23,42,0.12)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_18px_38px_-6px_rgba(0,0,0,0.65),0_4px_14px_-2px_rgba(0,0,0,0.45)] dark:ring-[#4B5563]/15 ${openUpward ? 'bottom-full mb-2' : 'top-full mt-2'
            } ${alignRight ? 'right-0' : 'left-0'} ${
            isMenuClosing
              ? `${openUpward ? 'dhaanya-popover-up-out' : 'dhaanya-popover-down-out'} pointer-events-none`
              : openUpward
                ? 'dhaanya-popover-up-in'
                : 'dhaanya-popover-down-in'
          } ${menuClassName}`}
        >
          <div className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
            {visibleOptions.length === 0 ? (
              <p className="px-3 py-2 text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">
                {resolvedEmptyMessage}
              </p>
            ) : (
              visibleOptions.map((option, idx) => {
                const isSelected = option.value === value && !searchValue;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={option.value || '__all__'}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelect(option)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors focus:outline-hidden ${isSelected
                      ? 'bg-[#15548A] text-white shadow-xs dark:bg-[#2C313A]'
                      : isHighlighted
                        ? 'bg-[#EBF3FA] text-[#15548A] dark:bg-[#13161B] dark:text-[#E5E7EB]'
                        : 'text-[#202B36] hover:bg-[#F7F8F7] hover:text-[#15548A] dark:text-[#E5E7EB] dark:hover:bg-[#1E2229] dark:hover:text-white'
                      }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
