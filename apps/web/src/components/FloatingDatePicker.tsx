import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { POPOVER_EXIT_MS, useAnimatedPresence } from '../hooks/useAnimatedPresence';

interface FloatingDatePickerProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  allowFuture?: boolean;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  allowClear?: boolean;
  className?: string;
  triggerClassName?: string;
}

interface ParsedDateParts {
  year: number;
  monthIndex: number; // 0..11
  day: number; // 1..31
}

type CalendarViewMode = 'days' | 'months' | 'years';

const POPOVER_WIDTH = 304;
const POPOVER_FALLBACK_HEIGHT = 340;
const YEAR_GRID_SIZE = 12;

function parseIsoDate(isoDate: string): ParsedDateParts | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (
    probe.getUTCFullYear() !== y ||
    probe.getUTCMonth() !== m - 1 ||
    probe.getUTCDate() !== d
  ) {
    return null;
  }
  return { year: y, monthIndex: m - 1, day: d };
}

function formatIsoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(
    day
  ).padStart(2, '0')}`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function getLocalYesterdayIso(): string {
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return formatIsoDate(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate());
}

function getCalendarLocale(language: string): string {
  if (language === 'hi') return 'hi-IN';
  if (language === 'mr') return 'mr-IN';
  return 'en-IN';
}

/**
 * Themed floating monthly calendar picker with DhaanyaOS curved edges, elevation shadow,
 * gold accents, month & year selectors, Today / Yesterday shortcuts, and automatic hiding
 * of future dates exceeding the current local date.
 */
export const FloatingDatePicker: React.FC<FloatingDatePickerProps> = ({
  id,
  ariaLabel,
  value,
  onChange,
  min,
  max,
  allowFuture = false,
  placeholder,
  disabled = false,
  required = false,
  allowClear = true,
  className = '',
  triggerClassName = '',
}) => {
  const generatedId = useId();
  const controlId = id || generatedId;
  const { t, language } = useTranslation();
  const pickerCopy = t.datePicker;
  const locale = getCalendarLocale(language);

  const [todayIso, setTodayIso] = useState<string>(() => getLocalTodayIso());
  const [yesterdayIso, setYesterdayIso] = useState<string>(() => getLocalYesterdayIso());

  const parsedSelected = useMemo(() => parseIsoDate(value), [value]);
  const parsedToday = useMemo(() => parseIsoDate(todayIso)!, [todayIso]);

  const effectiveMax = useMemo(() => {
    if (allowFuture) return max || undefined;
    if (max && max < todayIso) return max;
    return todayIso;
  }, [allowFuture, max, todayIso]);

  const parsedEffectiveMax = useMemo(
    () => (effectiveMax ? parseIsoDate(effectiveMax) : null),
    [effectiveMax]
  );

  const [isOpen, setIsOpen] = useState(false);
  const { shouldRender: shouldRenderPopover, isClosing: isPopoverClosing } = useAnimatedPresence(
    isOpen,
    POPOVER_EXIT_MS
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>('days');
  const [viewYear, setViewYear] = useState<number>(
    () => parsedSelected?.year ?? parsedToday.year
  );
  const [viewMonthIndex, setViewMonthIndex] = useState<number>(
    () => parsedSelected?.monthIndex ?? parsedToday.monthIndex
  );
  const [yearRangeEnd, setYearRangeEnd] = useState<number>(
    () => parsedEffectiveMax?.year ?? parsedToday.year
  );
  const [popoverStyle, setPopoverStyle] = useState<{
    top: number;
    left: number;
    openUpward: boolean;
  }>({
    top: 0,
    left: 0,
    openUpward: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 16);
    const measuredHeight =
      popoverRef.current?.getBoundingClientRect().height || POPOVER_FALLBACK_HEIGHT;

    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, rect.right - width);
    }
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUpward = spaceBelow < measuredHeight + 12 && spaceAbove > spaceBelow;

    const top = openUpward
      ? Math.max(8, rect.top - measuredHeight - 8)
      : Math.min(window.innerHeight - measuredHeight - 8, rect.bottom + 8);

    setPopoverStyle({ top, left, openUpward });
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
  }, [isOpen, viewMode, viewYear, viewMonthIndex, yearRangeEnd, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleViewportUpdate = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportUpdate);
    window.addEventListener('scroll', handleViewportUpdate, true);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportUpdate);
      window.removeEventListener('scroll', handleViewportUpdate, true);
    };
  }, [isOpen, updatePosition]);

  const computeYearRangeEnd = useCallback(
    (targetYear: number, capYear: number | null): number => {
      if (capYear === null) {
        return Math.ceil((targetYear + 1) / YEAR_GRID_SIZE) * YEAR_GRID_SIZE - 1;
      }
      const clampedTarget = Math.min(targetYear, capYear);
      const offsetFromCap = Math.floor((capYear - clampedTarget) / YEAR_GRID_SIZE);
      return capYear - offsetFromCap * YEAR_GRID_SIZE;
    },
    []
  );

  const handleToggle = () => {
    if (disabled) return;
    if (!isOpen) {
      const freshToday = getLocalTodayIso();
      const freshYesterday = getLocalYesterdayIso();
      setTodayIso(freshToday);
      setYesterdayIso(freshYesterday);

      const capIso = allowFuture
        ? max
        : max && max < freshToday
          ? max
          : freshToday;
      const capParsed = capIso ? parseIsoDate(capIso) : null;
      const anchor =
        parsedSelected && (!capIso || value <= capIso)
          ? parsedSelected
          : capParsed || parseIsoDate(freshToday)!;

      setViewYear(anchor.year);
      setViewMonthIndex(anchor.monthIndex);
      setYearRangeEnd(computeYearRangeEnd(anchor.year, capParsed?.year ?? null));
      setViewMode('days');
    }
    setIsOpen((prev) => !prev);
  };

  const weekdayLabels = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    return Array.from({ length: 7 }, (_, index) =>
      formatter.format(new Date(Date.UTC(2026, 0, 4 + index))).slice(0, 2)
    );
  }, [locale]);

  const monthNames = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { month: 'short' });
    return Array.from({ length: 12 }, (_, idx) =>
      formatter.format(new Date(Date.UTC(2026, idx, 1)))
    );
  }, [locale]);

  const activeMonthTitle = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
        new Date(Date.UTC(viewYear, viewMonthIndex, 1))
      ),
    [locale, viewMonthIndex, viewYear]
  );

  const calendarWeeks = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonthIndex, 1)).getUTCDay();
    const daysInCurrentMonth = new Date(Date.UTC(viewYear, viewMonthIndex + 1, 0)).getUTCDate();
    const prevMonthYear = viewMonthIndex === 0 ? viewYear - 1 : viewYear;
    const prevMonthIdx = viewMonthIndex === 0 ? 11 : viewMonthIndex - 1;
    const daysInPrevMonth = new Date(Date.UTC(prevMonthYear, prevMonthIdx + 1, 0)).getUTCDate();
    const nextMonthYear = viewMonthIndex === 11 ? viewYear + 1 : viewYear;
    const nextMonthIdx = viewMonthIndex === 11 ? 0 : viewMonthIndex + 1;

    const cells: Array<{
      iso: string;
      day: number;
      isCurrentMonth: boolean;
    }> = [];

    for (let i = firstWeekday - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      cells.push({
        iso: formatIsoDate(prevMonthYear, prevMonthIdx, day),
        day,
        isCurrentMonth: false,
      });
    }

    for (let day = 1; day <= daysInCurrentMonth; day++) {
      cells.push({
        iso: formatIsoDate(viewYear, viewMonthIndex, day),
        day,
        isCurrentMonth: true,
      });
    }

    let nextDay = 1;
    while (cells.length < 42) {
      cells.push({
        iso: formatIsoDate(nextMonthYear, nextMonthIdx, nextDay),
        day: nextDay,
        isCurrentMonth: false,
      });
      nextDay += 1;
    }

    const weeks: Array<typeof cells> = [];
    for (let i = 0; i < cells.length; i += 7) {
      const week = cells.slice(i, i + 7);
      // Omit trailing rows where every day exceeds the maximum allowed date
      if (effectiveMax && week.every((cell) => cell.iso > effectiveMax)) {
        continue;
      }
      weeks.push(week);
    }

    return weeks;
  }, [effectiveMax, viewMonthIndex, viewYear]);

  const isExceedingMax = useCallback(
    (iso: string) => Boolean(effectiveMax && iso > effectiveMax),
    [effectiveMax]
  );

  const isBeforeMin = useCallback((iso: string) => Boolean(min && iso < min), [min]);

  const isDateSelectable = useCallback(
    (iso: string) => !isExceedingMax(iso) && !isBeforeMin(iso),
    [isBeforeMin, isExceedingMax]
  );

  const canGoNextMonth = useMemo(() => {
    if (!effectiveMax) return true;
    const next = new Date(Date.UTC(viewYear, viewMonthIndex + 1, 1));
    const nextFirstIso = formatIsoDate(next.getUTCFullYear(), next.getUTCMonth(), 1);
    return nextFirstIso <= effectiveMax;
  }, [effectiveMax, viewMonthIndex, viewYear]);

  const canGoNextYear = useMemo(() => {
    if (!parsedEffectiveMax) return true;
    return viewYear < parsedEffectiveMax.year;
  }, [parsedEffectiveMax, viewYear]);

  const canGoNextYearPage = useMemo(() => {
    if (!parsedEffectiveMax) return true;
    return yearRangeEnd < parsedEffectiveMax.year;
  }, [parsedEffectiveMax, yearRangeEnd]);

  const visibleYears = useMemo(() => {
    const startYear = yearRangeEnd - (YEAR_GRID_SIZE - 1);
    return Array.from({ length: YEAR_GRID_SIZE }, (_, idx) => startYear + idx).filter((yr) =>
      parsedEffectiveMax ? yr <= parsedEffectiveMax.year : true
    );
  }, [parsedEffectiveMax, yearRangeEnd]);

  const stepMonth = (delta: number) => {
    if (delta > 0 && !canGoNextMonth) return;
    const next = new Date(Date.UTC(viewYear, viewMonthIndex + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonthIndex(next.getUTCMonth());
  };

  const stepYear = (delta: number) => {
    if (delta > 0 && !canGoNextYear) return;
    const nextYear = viewYear + delta;
    setViewYear(nextYear);
    if (parsedEffectiveMax && nextYear === parsedEffectiveMax.year) {
      setViewMonthIndex((m) => Math.min(m, parsedEffectiveMax.monthIndex));
    }
  };

  const handleSelectDate = (iso: string) => {
    if (!isDateSelectable(iso)) return;
    onChange(iso);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleClear = (event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (required || disabled) return;
    onChange('');
    setIsOpen(false);
  };

  const displayValue = useMemo(() => {
    if (!parsedSelected) return '';
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(
      new Date(Date.UTC(parsedSelected.year, parsedSelected.monthIndex, parsedSelected.day))
    );
  }, [locale, parsedSelected]);

  const isTodaySelectable = isDateSelectable(todayIso);
  const isYesterdaySelectable = isDateSelectable(yesterdayIso);

  const yearRangeStartLabel = visibleYears[0] ?? yearRangeEnd - (YEAR_GRID_SIZE - 1);
  const yearRangeEndLabel = visibleYears[visibleYears.length - 1] ?? yearRangeEnd;

  return (
    <div className={`relative ${className}`}>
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
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        className={`relative flex w-full items-center justify-between gap-2 rounded-xl border border-[#D7DEE7] bg-white px-3 text-left text-sm font-medium text-[#202B36] shadow-2xs transition-all duration-150 focus:border-[#15548A] focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/20 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#ECEEF2] dark:focus:border-[#38BDF8] dark:focus:ring-[#258DB1]/25 ${
          isOpen
            ? 'border-[#15548A] ring-2 ring-[#15548A]/20 dark:border-[#4B5563] dark:ring-[#4B5563]/25'
            : ''
        } ${triggerClassName}`}
      >
        <span
          className={`truncate tabular-nums ${
            !displayValue ? 'font-normal text-[#64748B] dark:text-[#9CA3AF]' : ''
          }`}
        >
          {displayValue || placeholder || pickerCopy.placeholder}
        </span>

        <span className="flex shrink-0 items-center gap-1">
          {allowClear && !required && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label={pickerCopy.clear}
              onClick={handleClear}
              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#E5E9EF]/70 hover:text-[#202B36] dark:text-[#9CA3AF] dark:hover:bg-[#282D37] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          )}
          <Calendar
            className="h-4 w-4 shrink-0 text-[#15548A] dark:text-[#E5E7EB]"
            aria-hidden="true"
          />
        </span>

        {isOpen && (
          <span
            className="absolute -bottom-0.5 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-[#F4B51B]"
            aria-hidden="true"
          />
        )}
      </button>

      {shouldRenderPopover &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-modal="false"
            aria-label={ariaLabel || pickerCopy.placeholder}
            style={{
              top: `${popoverStyle.top}px`,
              left: `${popoverStyle.left}px`,
              width: `${Math.min(POPOVER_WIDTH, window.innerWidth - 16)}px`,
            }}
            className={`fixed z-[95] rounded-2xl border border-[#CBD5E1] bg-white p-3.5 shadow-[0_18px_42px_-8px_rgba(21,84,138,0.28),0_8px_18px_-4px_rgba(15,23,42,0.14)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_22px_46px_-8px_rgba(0,0,0,0.75)] dark:ring-[#4B5563]/15 ${
              isPopoverClosing
                ? `${popoverStyle.openUpward ? 'dhaanya-popover-up-out' : 'dhaanya-popover-down-out'} pointer-events-none`
                : popoverStyle.openUpward
                  ? 'dhaanya-popover-up-in'
                  : 'dhaanya-popover-down-in'
            }`}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="h-1 w-6 rounded-full bg-[#F4B51B]" aria-hidden="true" />
              {parsedSelected && (
                <span className="text-[11px] font-semibold tabular-nums text-[#15548A] dark:text-[#E5E7EB]">
                  {displayValue}
                </span>
              )}
            </div>

            {viewMode === 'years' ? (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setYearRangeEnd((y) => y - YEAR_GRID_SIZE)}
                    aria-label={pickerCopy.previousYears}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewMode('months')}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-sm font-extrabold text-[#202B36] hover:bg-[#F7F8F7] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229]"
                  >
                    <span>
                      {yearRangeStartLabel} – {yearRangeEndLabel}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 rotate-180 text-[#15548A] dark:text-[#E5E7EB]" />
                  </button>

                  {canGoNextYearPage ? (
                    <button
                      type="button"
                      onClick={() =>
                        setYearRangeEnd((y) =>
                          parsedEffectiveMax
                            ? Math.min(parsedEffectiveMax.year, y + YEAR_GRID_SIZE)
                            : y + YEAR_GRID_SIZE
                        )
                      }
                      aria-label={pickerCopy.nextYears}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <span className="h-8 w-8" aria-hidden="true" />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 py-1">
                  {visibleYears.map((yr) => {
                    const isActiveYear = yr === viewYear;
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setViewYear(yr);
                          if (parsedEffectiveMax && yr === parsedEffectiveMax.year) {
                            setViewMonthIndex((m) => Math.min(m, parsedEffectiveMax.monthIndex));
                          }
                          setViewMode('months');
                        }}
                        className={`h-10 rounded-xl text-xs font-bold tabular-nums transition-colors ${
                          isActiveYear
                            ? 'bg-[#15548A] text-white shadow-xs dark:bg-[#2C313A]'
                            : 'text-[#202B36] hover:bg-[#EBF3FA] hover:text-[#15548A] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229] dark:hover:text-white'
                        }`}
                      >
                        {yr}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : viewMode === 'months' ? (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => stepYear(-1)}
                    aria-label={pickerCopy.previousYear}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setYearRangeEnd(
                        computeYearRangeEnd(viewYear, parsedEffectiveMax?.year ?? null)
                      );
                      setViewMode('years');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-sm font-extrabold text-[#202B36] hover:bg-[#F7F8F7] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229]"
                  >
                    <span>{viewYear}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                  </button>

                  {canGoNextYear ? (
                    <button
                      type="button"
                      onClick={() => stepYear(1)}
                      aria-label={pickerCopy.nextYear}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <span className="h-8 w-8" aria-hidden="true" />
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5 py-1">
                  {monthNames.map((label, idx) => {
                    const monthFirstIso = formatIsoDate(viewYear, idx, 1);
                    if (isExceedingMax(monthFirstIso)) {
                      return null;
                    }
                    const isActiveMonth = idx === viewMonthIndex;
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          setViewMonthIndex(idx);
                          setViewMode('days');
                        }}
                        className={`h-10 rounded-xl text-xs font-bold transition-colors ${
                          isActiveMonth
                            ? 'bg-[#15548A] text-white shadow-xs dark:bg-[#2C313A]'
                            : 'text-[#202B36] hover:bg-[#EBF3FA] hover:text-[#15548A] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229] dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => stepMonth(-1)}
                    aria-label={pickerCopy.previousMonth}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewMode('months')}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-sm font-extrabold text-[#202B36] transition-colors hover:bg-[#F7F8F7] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229]"
                  >
                    <span>{activeMonthTitle}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[#15548A] dark:text-[#E5E7EB]" />
                  </button>

                  {canGoNextMonth ? (
                    <button
                      type="button"
                      onClick={() => stepMonth(1)}
                      aria-label={pickerCopy.nextMonth}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#15548A] transition-colors hover:bg-[#E5E9EF]/70 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB] dark:hover:bg-[#282D37]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <span className="h-8 w-8" aria-hidden="true" />
                  )}
                </div>

                <div className="mb-1 grid grid-cols-7 gap-1 text-center">
                  {weekdayLabels.map((weekday, idx) => (
                    <span
                      key={`${weekday}-${idx}`}
                      className="py-1 text-[11px] font-bold uppercase tracking-wide text-[#64748B] dark:text-[#9CA3AF]"
                    >
                      {weekday}
                    </span>
                  ))}
                </div>

                <div className="space-y-1">
                  {calendarWeeks.map((week, weekIdx) => (
                    <div key={week[0]?.iso || weekIdx} className="grid grid-cols-7 gap-1">
                      {week.map((cell) => {
                        if (isExceedingMax(cell.iso)) {
                          return (
                            <span
                              key={cell.iso}
                              aria-hidden="true"
                              className="h-9 w-full"
                            />
                          );
                        }

                        const isSelected = cell.iso === value;
                        const isToday = cell.iso === todayIso;
                        const isBlockedByMin = isBeforeMin(cell.iso);

                        return (
                          <button
                            key={cell.iso}
                            type="button"
                            disabled={isBlockedByMin}
                            onClick={() => handleSelectDate(cell.iso)}
                            aria-pressed={isSelected}
                            aria-current={isToday ? 'date' : undefined}
                            className={`relative flex h-9 w-full items-center justify-center rounded-xl text-xs font-semibold tabular-nums transition-colors ${
                              isSelected
                                ? 'bg-[#15548A] font-bold text-white shadow-xs dark:bg-[#2C313A]'
                                : isBlockedByMin
                                  ? 'cursor-not-allowed text-[#94A3B8]/40 dark:text-[#64748B]/40'
                                  : cell.isCurrentMonth
                                    ? 'text-[#202B36] hover:bg-[#EBF3FA] hover:text-[#15548A] dark:text-[#ECEEF2] dark:hover:bg-[#1E2229] dark:hover:text-white'
                                    : 'text-[#94A3B8] hover:bg-[#F7F8F7] dark:text-[#64748B] dark:hover:bg-[#1E2229]/60'
                            } ${
                              isToday && !isSelected
                                ? 'ring-1 ring-[#F4B51B] font-bold text-[#15548A] dark:text-[#E5E7EB]'
                                : ''
                            }`}
                          >
                            {cell.day}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E5E9EF] pt-2.5 dark:border-[#2A2F38]">
              {allowClear && !required ? (
                <button
                  type="button"
                  disabled={!value}
                  onClick={() => handleClear()}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[#64748B] transition-colors hover:bg-[#F7F8F7] hover:text-[#202B36] disabled:opacity-40 dark:text-[#9CA3AF] dark:hover:bg-[#1E2229] dark:hover:text-white"
                >
                  {pickerCopy.clear}
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-1.5">
                {isYesterdaySelectable && (
                  <button
                    type="button"
                    onClick={() => handleSelectDate(yesterdayIso)}
                    className="rounded-lg border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-1 text-xs font-semibold text-[#475569] transition-colors hover:border-[#15548A]/40 hover:text-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB] dark:hover:border-[#525B6B]/40 dark:hover:text-white"
                  >
                    {pickerCopy.yesterday}
                  </button>
                )}

                {isTodaySelectable && (
                  <button
                    type="button"
                    onClick={() => handleSelectDate(todayIso)}
                    className="rounded-lg bg-[#15548A]/10 px-3 py-1 text-xs font-bold text-[#15548A] transition-colors hover:bg-[#15548A]/20 dark:bg-[#2A2F38] dark:text-[#E5E7EB] dark:hover:bg-[#343A46]"
                  >
                    {pickerCopy.today}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
