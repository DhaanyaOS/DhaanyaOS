import React from 'react';

interface SkeletonBoxProps {
  className?: string;
}

/**
 * Base DhaanyaOS shimmer block using navy/cyan/gold-tinted gradient sweep in light and dark mode.
 */
export const SkeletonBox: React.FC<SkeletonBoxProps> = ({ className = '' }) => (
  <div aria-hidden="true" className={`dhaanya-shimmer rounded-lg ${className}`} />
);

/**
 * Shared donut + capacity summary skeleton matching WarehouseStockDonut layout.
 */
export const DonutSummarySkeleton: React.FC = () => (
  <div className="flex items-center gap-4 p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151]">
    <div
      aria-hidden="true"
      className="relative w-16 h-16 shrink-0 rounded-full p-2 dhaanya-shimmer"
    >
      <div className="w-full h-full rounded-full bg-[#F7F8F7] dark:bg-[#182334]" />
    </div>
    <div className="flex-1 space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-3">
        <SkeletonBox className="h-3 w-16" />
        <SkeletonBox className="h-3.5 w-20" />
      </div>
      <div className="flex items-center justify-between gap-3">
        <SkeletonBox className="h-3 w-14" />
        <SkeletonBox className="h-3.5 w-20" />
      </div>
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#E5E9EF] dark:border-[#374151]">
        <SkeletonBox className="h-3 w-20" />
        <SkeletonBox className="h-3.5 w-24" />
      </div>
    </div>
  </div>
);

/**
 * Owner Overview Dashboard skeleton (Business identity + metadata grid + warehouse summary card).
 */
export const OwnerDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading dashboard">
    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBox className="h-6 w-20 rounded-full" />
          <SkeletonBox className="h-6 w-20 rounded-full" />
          <SkeletonBox className="h-6 w-28 rounded-full" />
        </div>
        <div className="flex items-center gap-3">
          <SkeletonBox className="h-8 w-8 rounded-xl shrink-0" />
          <SkeletonBox className="h-8 w-56 sm:w-72" />
        </div>
        <SkeletonBox className="h-4 w-72 max-w-full" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-2.5"
          >
            <SkeletonBox className="h-3.5 w-24" />
            <SkeletonBox className="h-5 w-32" />
          </div>
        ))}
      </div>
    </div>

    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6">
      <div className="space-y-3 flex-1">
        <div className="flex items-center gap-2.5">
          <SkeletonBox className="h-9 w-9 rounded-lg shrink-0" />
          <SkeletonBox className="h-5 w-44" />
        </div>
        <SkeletonBox className="h-4 w-64 max-w-full" />
        <div className="flex items-center gap-6 pt-2">
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
          <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
        </div>
      </div>
      <SkeletonBox className="h-10 w-44 rounded-xl shrink-0" />
    </div>
  </div>
);

/**
 * Warehouse card grid skeleton; supports owner and employee warehouse layouts.
 */
export const WarehouseCardsSkeleton: React.FC<{
  count?: number;
  columns?: 'single' | 'double';
}> = ({ count = 4, columns = 'double' }) => (
  <div
    className={`grid grid-cols-1 gap-4 ${columns === 'double' ? 'lg:grid-cols-2' : ''}`}
    role="status"
    aria-busy="true"
    aria-label="Loading warehouses"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-6 w-20 rounded-md" />
              <SkeletonBox className="h-6 w-16 rounded-full" />
            </div>
            <SkeletonBox className="h-8 w-16 rounded-lg" />
          </div>
          <SkeletonBox className="h-6 w-48" />
          <SkeletonBox className="h-6 w-32 rounded-lg" />
          <DonutSummarySkeleton />
        </div>

        <div className="space-y-3 pt-2 border-t border-[#E5E9EF] dark:border-[#374151]">
          <div className="space-y-1.5">
            <SkeletonBox className="h-3.5 w-36" />
            <SkeletonBox className="h-3 w-52 max-w-full" />
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <SkeletonBox className="h-5 w-24 rounded-md" />
            <SkeletonBox className="h-5 w-20 rounded-md" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

/**
 * Employees directory 2-column skeleton matching EmployeesPage.
 */
export const EmployeesPageSkeleton: React.FC = () => (
  <div className="space-y-8" role="status" aria-busy="true" aria-label="Loading employees">
    <section className="space-y-3">
      <div className="flex items-center gap-2.5">
        <SkeletonBox className="h-6 w-40" />
        <SkeletonBox className="h-5 w-8 rounded-full" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-5 w-20 rounded-md" />
              <SkeletonBox className="h-5 w-16 rounded-full" />
            </div>
            <div className="space-y-2">
              <SkeletonBox className="h-6 w-44" />
              <SkeletonBox className="h-4 w-32" />
            </div>
            <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#374151] flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <SkeletonBox className="h-6 w-24 rounded-md" />
                <SkeletonBox className="h-6 w-20 rounded-md" />
              </div>
              <SkeletonBox className="h-8 w-28 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </section>
  </div>
);

/**
 * Modal checklist skeleton for loading warehouses inside Employee warehouse assignment modal.
 */
export const WarehouseAssignmentModalSkeleton: React.FC = () => (
  <div className="space-y-2.5 py-2" role="status" aria-busy="true" aria-label="Loading warehouses">
    {[0, 1, 2].map((idx) => (
      <div
        key={idx}
        className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E9EF] dark:border-[#374151] bg-[#F7F8F7] dark:bg-[#182334]"
      >
        <SkeletonBox className="h-4 w-4 rounded shrink-0" />
        <div className="flex-1 space-y-1.5">
          <SkeletonBox className="h-4 w-40" />
          <SkeletonBox className="h-3 w-28" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Commodity catalogue skeleton matching CommoditiesPage rows.
 */
export const CommoditiesPageSkeleton: React.FC = () => (
  <div
    className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl shadow-xs overflow-hidden divide-y divide-[#E5E9EF] dark:divide-[#374151]"
    role="status"
    aria-busy="true"
    aria-label="Loading commodities"
  >
    {[0, 1, 2, 3, 4].map((idx) => (
      <div key={idx} className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <SkeletonBox className="h-10 w-10 rounded-xl shrink-0" />
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-5 w-36" />
              <SkeletonBox className="h-5 w-16 rounded-full" />
            </div>
            <SkeletonBox className="h-3.5 w-28" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <SkeletonBox className="h-8 w-20 rounded-lg" />
          <SkeletonBox className="h-8 w-24 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Scrollable submission list rows skeleton for StockApprovalsPage, EmployeeSubmissionsPage, and EmployeeStockEntry.
 */
export const SubmissionListRowsSkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div
    className="divide-y divide-[#E5E9EF] dark:divide-[#374151]"
    role="status"
    aria-busy="true"
    aria-label="Loading submissions"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-5 w-24 rounded-full" />
            <SkeletonBox className="h-4 w-16" />
          </div>
          <SkeletonBox className="h-3.5 w-20" />
        </div>
        <div className="flex items-center justify-between gap-3">
          <SkeletonBox className="h-4 w-44" />
          <SkeletonBox className="h-4 w-20" />
        </div>
        <SkeletonBox className="h-3 w-36" />
      </div>
    ))}
  </div>
);

/**
 * Right-pane / modal submission detail skeleton matching StockApprovalsPage and EmployeeSubmissionsPage.
 */
export const SubmissionDetailSkeleton: React.FC = () => (
  <div
    className="divide-y divide-[#E5E9EF] dark:divide-[#374151]"
    role="status"
    aria-busy="true"
    aria-label="Loading submission details"
  >
    <div className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <SkeletonBox className="h-5 w-28 rounded-full" />
        <SkeletonBox className="h-4 w-16" />
        <SkeletonBox className="h-4 w-24" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-1.5">
            <SkeletonBox className="h-3 w-20" />
            <SkeletonBox className="h-4 w-32" />
          </div>
        ))}
      </div>
    </div>
    <div className="p-4 space-y-2.5">
      <SkeletonBox className="h-3.5 w-32" />
      <SkeletonBox className="h-9 w-full rounded-lg" />
      <SkeletonBox className="h-9 w-full rounded-lg" />
    </div>
    <div className="p-4 flex gap-2">
      <SkeletonBox className="h-9 w-24 rounded-lg" />
      <SkeletonBox className="h-9 w-24 rounded-lg" />
    </div>
  </div>
);

/**
 * Full master-detail skeleton for initial load on StockApprovalsPage and EmployeeSubmissionsPage.
 */
export const SubmissionsMasterDetailSkeleton: React.FC = () => (
  <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading submissions workspace">
    <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E5E9EF] dark:border-[#374151] pb-4">
      <SkeletonBox className="h-9 w-40 rounded-lg" />
      <SkeletonBox className="h-9 w-36 rounded-lg" />
      <SkeletonBox className="h-9 w-36 rounded-lg" />
    </div>
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.95fr)] lg:items-start">
      <div className="rounded-2xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E9EF] dark:border-[#374151] px-4 py-3">
          <SkeletonBox className="h-4 w-32" />
          <SkeletonBox className="h-4 w-8" />
        </div>
        <SubmissionListRowsSkeleton count={4} />
      </div>
      <div className="hidden lg:block rounded-2xl border border-[#E5E9EF] dark:border-[#374151] bg-white dark:bg-[#1F2937] overflow-hidden">
        <div className="border-b border-[#E5E9EF] dark:border-[#374151] px-4 py-3">
          <SkeletonBox className="h-4 w-36" />
        </div>
        <SubmissionDetailSkeleton />
      </div>
    </div>
  </div>
);

/**
 * Employee Dashboard skeleton (KPI cards + assigned warehouse overview cards).
 */
export const EmployeeDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading employee dashboard">
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-2.5"
        >
          <SkeletonBox className="h-3.5 w-28" />
          <SkeletonBox className="h-8 w-24" />
          <SkeletonBox className="h-3 w-36" />
        </div>
      ))}
    </div>
    <WarehouseCardsSkeleton count={2} />
  </div>
);

/**
 * Employee single-warehouse stock dashboard skeleton.
 */
export const EmployeeWarehouseDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading warehouse stock">
    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-6 shadow-xs grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <SkeletonBox className="h-6 w-20 rounded-md" />
          <SkeletonBox className="h-6 w-16 rounded-full" />
        </div>
        <SkeletonBox className="h-7 w-56" />
        <SkeletonBox className="h-4 w-64 max-w-full" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="p-3 rounded-xl bg-[#F7F8F7] dark:bg-[#182334] border border-[#E5E9EF] dark:border-[#374151] space-y-2"
            >
              <SkeletonBox className="h-3 w-20" />
              <SkeletonBox className="h-5 w-24" />
            </div>
          ))}
        </div>
      </div>
      <DonutSummarySkeleton />
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-3">
        <SkeletonBox className="h-5 w-40" />
        <SkeletonBox className="h-12 w-full rounded-xl" />
        <SkeletonBox className="h-12 w-full rounded-xl" />
        <SkeletonBox className="h-12 w-full rounded-xl" />
      </div>
      <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 shadow-xs space-y-3">
        <SkeletonBox className="h-5 w-40" />
        <SkeletonBox className="h-14 w-full rounded-xl" />
        <SkeletonBox className="h-14 w-full rounded-xl" />
        <SkeletonBox className="h-14 w-full rounded-xl" />
      </div>
    </div>
  </div>
);

/**
 * Employee Stock Movement workspace skeleton (form card + recent history card).
 */
export const StockMovementPageSkeleton: React.FC = () => (
  <div
    className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-6"
    role="status"
    aria-busy="true"
    aria-label="Loading stock movement form"
  >
    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
      <SkeletonBox className="h-6 w-48" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SkeletonBox className="h-11 w-full rounded-xl" />
        <SkeletonBox className="h-11 w-full rounded-xl" />
      </div>
      <SkeletonBox className="h-24 w-full rounded-xl" />
      <SkeletonBox className="h-16 w-full rounded-xl" />
      <div className="flex justify-end">
        <SkeletonBox className="h-10 w-40 rounded-xl" />
      </div>
    </div>
    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
      <SkeletonBox className="h-6 w-40" />
      <SubmissionListRowsSkeleton count={3} />
    </div>
  </div>
);

/**
 * Full-screen workspace shell skeleton used during initial session/role verification in route guards.
 */
export const RouteGateSkeleton: React.FC<{ label?: string }> = ({ label }) => (
  <div
    className="min-h-screen bg-[#F7F8F7] dark:bg-[#111827] flex flex-col"
    role="status"
    aria-busy="true"
    aria-label={label || 'Loading DhaanyaOS'}
  >
    {/* Top Header Bar Skeleton */}
    <div className="h-16 bg-white dark:bg-[#1F2937] border-b border-[#E5E9EF] dark:border-[#374151] px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img
          src="/brand/dhaanyaos-logo.png"
          alt="DhaanyaOS"
          className="h-9 w-9 rounded-xl object-contain"
        />
        <SkeletonBox className="h-5 w-28 hidden sm:block" />
        <SkeletonBox className="h-7 w-32 rounded-lg hidden md:block" />
      </div>
      <div className="flex items-center gap-2.5">
        <SkeletonBox className="h-8 w-28 rounded-full" />
        <SkeletonBox className="h-8 w-8 sm:w-32 rounded-xl" />
        <SkeletonBox className="h-8 w-16 rounded-xl" />
      </div>
    </div>

    <div className="flex-1 flex">
      {/* Sidebar Skeleton on Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white dark:bg-[#1F2937] border-r border-[#E5E9EF] dark:border-[#374151] p-4 flex-col justify-between">
        <div className="space-y-2.5 pt-2">
          <div className="h-1 w-8 bg-[#F4B51B]/70 rounded-full mb-4" />
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBox key={idx} className="h-10 w-full rounded-xl" />
          ))}
        </div>
        <div className="p-3 rounded-xl border border-[#E5E9EF] dark:border-[#374151] flex items-center gap-3">
          <SkeletonBox className="h-9 w-9 rounded-full shrink-0" />
          <div className="space-y-1.5 flex-1">
            <SkeletonBox className="h-3.5 w-24" />
            <SkeletonBox className="h-3 w-16" />
          </div>
        </div>
      </aside>

      {/* Main Content Skeleton */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
        <div className="space-y-2">
          <div className="w-8 h-1 bg-[#F4B51B] rounded-full" />
          <SkeletonBox className="h-8 w-52" />
          <SkeletonBox className="h-4 w-72 max-w-full" />
        </div>
        <OwnerDashboardSkeleton />
        {label && (
          <p className="text-center text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#AAB5C2]">
            {label}
          </p>
        )}
      </main>
    </div>
  </div>
);

/**
 * Compact card skeleton for auth/invitation verification states.
 */
export const FormCardSkeleton: React.FC<{ label?: string }> = ({ label }) => (
  <div className="py-4 space-y-5" role="status" aria-busy="true" aria-label={label || 'Loading'}>
    <div className="space-y-2.5">
      <div className="w-8 h-1 bg-[#F4B51B]/70 rounded-full" />
      <SkeletonBox className="h-6 w-48" />
      <SkeletonBox className="h-4 w-64 max-w-full" />
    </div>
    <div className="space-y-3">
      <SkeletonBox className="h-11 w-full rounded-xl" />
      <SkeletonBox className="h-11 w-full rounded-xl" />
      <SkeletonBox className="h-11 w-full rounded-xl" />
    </div>
    <SkeletonBox className="h-11 w-full rounded-xl" />
    {label && (
      <p className="text-center text-xs font-medium text-[#64748B] dark:text-[#AAB5C2]">{label}</p>
    )}
  </div>
);

/**
 * Progressive loading state for the owner dashboard's warehouse and commodity stock overview.
 */
export const DashboardStockOverviewSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading stock overview">
    <div className="bg-white dark:bg-[#1F2937] border border-[#E5E9EF] dark:border-[#374151] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6">
      <div className="space-y-3 flex-1">
        <div className="flex items-center gap-2.5">
          <SkeletonBox className="h-9 w-9 rounded-lg shrink-0" />
          <SkeletonBox className="h-5 w-44" />
        </div>
        <SkeletonBox className="h-4 w-64 max-w-full" />
        <div className="flex items-center gap-6 pt-2">
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
          <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#374151]" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
        </div>
      </div>
      <SkeletonBox className="h-10 w-44 rounded-xl shrink-0" />
    </div>

    <div className="rounded-2xl border border-[#E5E9EF] bg-white p-5 shadow-xs dark:border-[#374151] dark:bg-[#1F2937] sm:p-7">
      <div className="mb-5 space-y-2">
        <SkeletonBox className="h-6 w-64 max-w-full" />
        <SkeletonBox className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((panel) => (
          <div key={panel} className="space-y-4 rounded-xl border border-[#E5E9EF] p-4 dark:border-[#374151] sm:p-5">
            <SkeletonBox className="h-5 w-52 max-w-full" />
            <SkeletonBox className="h-4 w-72 max-w-full" />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <SkeletonBox className="h-4 w-32 max-w-[60%]" />
                  <SkeletonBox className="h-4 w-20" />
                </div>
                <SkeletonBox className="h-2 w-full rounded-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  </div>
);

/**
 * Compact inline chip skeleton for progressive loading of assigned commodities inside warehouse cards.
 */
export const ChipRowSkeleton: React.FC = () => (
  <div className="flex flex-wrap gap-1.5" aria-hidden="true">
    <SkeletonBox className="h-5 w-24 rounded-md" />
    <SkeletonBox className="h-5 w-20 rounded-md" />
  </div>
);
