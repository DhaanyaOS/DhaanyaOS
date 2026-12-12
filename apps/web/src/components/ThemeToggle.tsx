import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

export const ThemeToggle: React.FC<{ className?: string }> = React.memo(({ className = '' }) => {
  const { theme, setTheme } = useTheme();

  return (
    <div
      className={`inline-flex items-center gap-0.5 p-1 bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-lg shadow-2xs transition-colors duration-200 ${className}`}
      role="group"
      aria-label="Theme selector"
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        className={`relative p-1.5 rounded-md transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#258DB1]/30 ${
          theme === 'light'
            ? 'bg-[#15548A] text-white shadow-xs'
            : 'text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]'
        }`}
        aria-pressed={theme === 'light'}
        aria-label="Switch to light theme"
        title="Light theme"
      >
        <Sun className="w-3.5 h-3.5" />
        {theme === 'light' && (
          <span
            className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-2 h-0.5 bg-[#F4B51B] rounded-full"
            aria-hidden="true"
          />
        )}
      </button>

      <button
        type="button"
        onClick={() => setTheme('dark')}
        className={`relative p-1.5 rounded-md transition-all duration-150 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#258DB1]/30 ${
          theme === 'dark'
            ? 'bg-[#258DB1] text-white shadow-xs'
            : 'text-[#64748B] dark:text-[#AAB5C2] hover:text-[#202B36] dark:hover:text-[#F3F4F6] hover:bg-[#F7F8F7] dark:hover:bg-[#182334]'
        }`}
        aria-pressed={theme === 'dark'}
        aria-label="Switch to dark theme"
        title="Dark theme"
      >
        <Moon className="w-3.5 h-3.5" />
        {theme === 'dark' && (
          <span
            className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-2 h-0.5 bg-[#F4B51B] rounded-full"
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
});

