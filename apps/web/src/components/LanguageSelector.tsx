import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { SupportedLanguage } from '../i18n/types';

export const LanguageSelector: React.FC<{ className?: string }> = React.memo(({ className = '' }) => {
  const { language, setLanguage, t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const options: { code: SupportedLanguage; label: string; short: string }[] = useMemo(
    () => [
      { code: 'en', label: t.language.en, short: 'EN' },
      { code: 'hi', label: t.language.hi, short: 'हिं' },
      { code: 'mr', label: t.language.mr, short: 'मरा' },
    ],
    [t.language.en, t.language.hi, t.language.mr]
  );

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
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

  const handleSelect = (code: SupportedLanguage) => {
    setLanguage(code);
    setIsOpen(false);
  };

  return (
    <>
      {/* Medium and smaller screens: compact Globe trigger + floating rounded dropdown */}
      <div ref={dropdownRef} className={`relative lg:hidden ${className}`}>
        <div className="inline-flex items-center p-1 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-lg shadow-2xs transition-colors duration-200">
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-label={t.language.selectorLabel}
            aria-haspopup="menu"
            aria-expanded={isOpen}
            title={t.language.selectorLabel}
            className={`relative p-1.5 rounded-md transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#258DB1]/30 ${
              isOpen
                ? 'bg-[#15548A] dark:bg-[#258DB1] text-white shadow-xs'
                : 'text-[#15548A] dark:text-[#38BDF8] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span
              className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-2 h-0.5 bg-[#F4B51B] rounded-full"
              aria-hidden="true"
            />
          </button>
        </div>

        {isOpen && (
          <div
            role="menu"
            aria-label={t.language.selectorLabel}
            className="absolute right-0 mt-2 w-44 rounded-2xl bg-white dark:bg-[#1F2937] border border-[#CBD5E1] dark:border-[#475569] shadow-[0_14px_34px_-6px_rgba(21,84,138,0.22),0_6px_14px_-4px_rgba(15,23,42,0.12)] ring-1 ring-[#15548A]/10 dark:shadow-[0_18px_38px_-6px_rgba(0,0,0,0.65),0_4px_14px_-2px_rgba(0,0,0,0.45)] dark:ring-[#38BDF8]/15 p-1.5 z-50"
          >
            <div className="space-y-1">
              {options.map((option) => {
                const isActive = language === option.code;
                return (
                  <button
                    key={option.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    onClick={() => handleSelect(option.code)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold rounded-xl transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#258DB1]/30 ${
                      isActive
                        ? 'bg-[#15548A] dark:bg-[#258DB1] text-white shadow-2xs'
                        : 'text-[#202B36] dark:text-[#F3F4F6] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{option.label}</span>
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isActive ? 'text-white/80' : 'text-[#64748B] dark:text-[#AAB5C2]'
                        }`}
                      >
                        {option.short}
                      </span>
                    </span>
                    {isActive && <Check className="w-3.5 h-3.5 text-[#F4B51B] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Larger than medium screens: unchanged inline language selector */}
      <div
        className={`hidden lg:inline-flex items-center gap-1.5 p-1 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-lg shadow-2xs transition-colors duration-200 ${className}`}
        role="group"
        aria-label={t.language.selectorLabel}
      >
        <div className="flex items-center pl-2 pr-1 text-[#64748B] dark:text-[#AAB5C2]" aria-hidden="true">
          <Globe className="w-3.5 h-3.5 text-[#15548A] dark:text-[#258DB1]" />
        </div>
        <div className="flex items-center gap-1">
          {options.map((option) => {
            const isActive = language === option.code;
            return (
              <button
                key={option.code}
                type="button"
                onClick={() => setLanguage(option.code)}
                className={`relative px-2.5 py-1 text-xs font-semibold rounded-md transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#258DB1]/30 ${
                  isActive
                    ? 'bg-[#15548A] dark:bg-[#258DB1] text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]'
                }`}
                aria-pressed={isActive}
              >
                <span>{option.label}</span>
                {isActive && (
                  <span
                    className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-2 h-0.5 bg-[#F4B51B] rounded-full"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
});
