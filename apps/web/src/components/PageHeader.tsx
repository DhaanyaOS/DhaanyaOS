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
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#202B36] dark:text-[#ECEEF2] tracking-tight flex items-center gap-2.5">
          {icon}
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
