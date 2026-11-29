import React from 'react';
import { Globe } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { SupportedLanguage } from '../i18n/types';

export const LanguageSelector: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { language, setLanguage, t } = useTranslation();

  const options: { code: SupportedLanguage; label: string; short: string }[] = [
    { code: 'en', label: t.language.en, short: 'EN' },
    { code: 'hi', label: t.language.hi, short: 'हिं' },
    { code: 'mr', label: t.language.mr, short: 'मरा' },
  ];

  return (
    <div
      className={`inline-flex items-center gap-1.5 p-1 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-lg shadow-2xs transition-colors duration-200 ${className}`}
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
              <span className="hidden sm:inline">{option.label}</span>
              <span className="sm:hidden">{option.short}</span>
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
  );
};
