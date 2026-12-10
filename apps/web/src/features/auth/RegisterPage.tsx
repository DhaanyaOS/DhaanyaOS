import React from 'react';
import { BrandingPanel } from './BrandingPanel';
import { RegisterForm } from './RegisterForm';
import { ThemeToggle } from '../../components/ThemeToggle';
import { SystemStatusBadge } from '../../components/SystemStatusBadge';
import { LanguageSelector } from '../../components/LanguageSelector';

export const RegisterPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] text-[#202B36] dark:text-[#F3F4F6] flex flex-col justify-between selection:bg-[#15548A] selection:text-white transition-colors duration-200">
      {/* Mobile Top Header (hidden on desktop) */}
      <header className="lg:hidden w-full bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 py-3 sticky top-0 z-40 shadow-2xs transition-colors duration-200">
        <div className="max-w-md mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <div className="p-1 bg-[#F7F8F7] rounded-lg border border-[#E5E9EF] dark:border-slate-700">
              <img
                src="/brand/dhaanyaos-logo.png"
                alt="DhaanyaOS Logo"
                className="h-9 w-auto object-contain"
              />
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SystemStatusBadge />
            <LanguageSelector />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 flex flex-col lg:flex-row">
        {/* Left Branding Panel (Desktop only) */}
        <BrandingPanel />

        {/* Right Registration Panel */}
        <section
          className="flex-1 flex flex-col justify-center px-4 sm:px-8 lg:px-12 xl:px-16 py-8 sm:py-12 bg-[#F7F8F7] dark:bg-[#111827] lg:bg-white lg:dark:bg-[#111827] transition-colors duration-200"
          aria-label="User Registration"
        >
          <RegisterForm />
        </section>
      </main>
    </div>
  );
};

