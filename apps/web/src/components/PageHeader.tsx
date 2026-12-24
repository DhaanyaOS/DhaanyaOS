import React from 'react';

interface PageHeaderProps {
  icon: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  eyebrow?: React.ReactNode;
  actions?: React.ReactNode;
}

/**
 * Memoized page header keeping static title, icon, accent bar, and primary action buttons
 * stable across in-page state updates and initial data shimmers.
 */
export const PageHeader: React.FC<PageHeaderProps> = React.memo(
  ({ icon, title, subtitle, badge, eyebrow, actions }) => (
    <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div>
        {eyebrow ? (
          eyebrow
        ) : (
          <div className="inline-block w-8 h-1 bg-[#F4B51B] rounded-full mb-2" />
        )}
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] tracking-tight flex items-center gap-3">
          {icon && (
            <span className="inline-flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl border border-[#15548A]/15 bg-[#15548A]/[0.08] text-[#15548A] shadow-2xs dark:border-[#323843] dark:bg-[#232730] dark:text-[#F4C452] [&_svg]:h-5 [&_svg]:w-5 sm:[&_svg]:h-6 sm:[&_svg]:w-6 [&_svg]:stroke-[2.1] [&_svg]:!text-[#15548A] dark:[&_svg]:!text-[#F4C452]">
              {icon}
            </span>
          )}
          <span>{title}</span>
          {badge}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#9CA3AF]">{subtitle}</p>
        )}
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </header>
  )
);
