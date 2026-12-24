import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../contexts/ThemeContext';

export const ThemeToggle: React.FC<{ className?: string }> = React.memo(({ className = '' }) => {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <div
      className={`inline-flex items-center p-1 bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-lg shadow-2xs transition-colors duration-200 ${className}`}
      role="group"
      aria-label="Theme selector"
    >
      <div className="relative grid grid-cols-2 items-center">
        {/* Sliding active backdrop pill + gold indicator */}
        <span
          aria-hidden="true"
          style={{ transform: isDark ? 'translateX(100%)' : 'translateX(0%)' }}
          className={`pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded-md shadow-xs will-change-transform transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none flex items-end justify-center ${
            isDark ? 'bg-[#2C313A]' : 'bg-[#15548A]'
          }`}
        >
          <span className="mb-0.5 h-0.5 w-2 rounded-full bg-[#F4B51B]" />
        </span>

        <button
          type="button"
          onClick={() => setTheme('light')}
          className={`relative z-10 flex items-center justify-center p-1.5 rounded-md transition-colors duration-200 active:scale-90 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#4B5563]/40 ${
            !isDark
              ? 'text-white'
              : 'text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2]'
          }`}
          aria-pressed={!isDark}
          aria-label="Switch to light theme"
          title="Light theme"
        >
          <Sun
            className={`w-3.5 h-3.5 transition-transform duration-300 ease-out motion-reduce:transition-none ${
              !isDark ? 'rotate-0 scale-105' : '-rotate-45 scale-90'
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => setTheme('dark')}
          className={`relative z-10 flex items-center justify-center p-1.5 rounded-md transition-colors duration-200 active:scale-90 focus:outline-hidden focus:ring-2 focus:ring-[#15548A]/30 dark:focus:ring-[#4B5563]/40 ${
            isDark
              ? 'text-white'
              : 'text-[#64748B] dark:text-[#9CA3AF] hover:text-[#202B36] dark:hover:text-[#ECEEF2]'
          }`}
          aria-pressed={isDark}
          aria-label="Switch to dark theme"
          title="Dark theme"
        >
          <Moon
            className={`w-3.5 h-3.5 transition-transform duration-300 ease-out motion-reduce:transition-none ${
              isDark ? 'scale-105' : 'scale-95'
            }`}
            fill={isDark ? 'currentColor' : 'none'}
            fillOpacity={isDark ? 0.16 : 0}
          />
        </button>
      </div>
    </div>
  );
});

