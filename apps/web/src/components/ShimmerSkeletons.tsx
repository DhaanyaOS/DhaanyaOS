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
  <div className="flex items-center gap-4 p-3.5 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38]">
    <div
      aria-hidden="true"
      className="relative w-16 h-16 shrink-0 rounded-full p-2 dhaanya-shimmer"
    >
      <div className="w-full h-full rounded-full bg-[#F7F8F7] dark:bg-[#13161B]" />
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
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
        <SkeletonBox className="h-3 w-20" />
        <SkeletonBox className="h-3.5 w-24" />
      </div>
    </div>
  </div>
);

/**
 * Owner Overview Dashboard skeleton matching AuthenticatedPlaceholder (Identity Card + Stock Overview).
 */
export const OwnerDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading dashboard">
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs space-y-2.5">
      <div className="flex items-center gap-3">
        <SkeletonBox className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl shrink-0" />
        <SkeletonBox className="h-8 w-52 sm:w-72" />
      </div>
      <SkeletonBox className="h-4 w-72 max-w-full" />
    </div>

    <DashboardStockOverviewSkeleton />
  </div>
);

/**
 * Compact inline bars shimmer for progressive stock distribution loading inside owner warehouse cards.
 */
export const CurrentStockBarsSkeleton: React.FC<{ count?: number }> = ({ count = 2 }) => (
  <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading stock distribution">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <SkeletonBox className="h-2 w-2 rounded-full shrink-0" />
            <SkeletonBox className="h-3.5 w-24" />
          </div>
          <SkeletonBox className="h-3.5 w-16" />
        </div>
        <SkeletonBox className="h-1.5 w-full rounded-full" />
      </div>
    ))}
  </div>
);

/**
 * Owner Warehouses directory horizontal card list skeleton matching WarehousesPage.
 */
export const OwnerWarehouseCardsSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="space-y-4" role="status" aria-busy="true" aria-label="Loading warehouses">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="relative rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-5 space-y-4"
      >
        <SkeletonBox className="absolute right-4 top-4 h-9 w-9 rounded-lg" />
        <div className="flex items-start justify-between gap-3 pr-12">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBox className="h-6 w-36" />
              <SkeletonBox className="h-6 w-20 rounded-md" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <SkeletonBox className="h-4 w-32" />
              <SkeletonBox className="h-4 w-28" />
            </div>
          </div>
          <SkeletonBox className="h-6 w-16 rounded-full shrink-0" />
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(0,1.85fr)_minmax(13rem,1fr)] md:items-start">
          <div className="hidden md:block rounded-xl border border-[#E5E9EF] bg-[#FAFBFC] px-3 py-3 dark:border-[#2A2F38] dark:bg-[#13161B]/70 space-y-3">
            <SkeletonBox className="h-3.5 w-28" />
            <CurrentStockBarsSkeleton count={2} />
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-1">
            {[0, 1].map((stat) => (
              <div
                key={stat}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
              >
                <SkeletonBox className="h-4 w-24 sm:w-28" />
                <SkeletonBox className="h-5 w-6" />
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-[#E5E9EF]/80 pt-3 dark:border-[#2A2F38]/80">
          <SkeletonBox className="h-4 w-36" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Warehouse card grid skeleton; supports single, 2-column, and 3-column (Employee My Warehouses) layouts.
 */
export const WarehouseCardsSkeleton: React.FC<{
  count?: number;
  columns?: 'single' | 'double' | 'triple';
  showEditAction?: boolean;
}> = ({ count = 4, columns = 'double', showEditAction = true }) => {
  const gridColsClass =
    columns === 'triple'
      ? 'md:grid-cols-2 lg:grid-cols-3 items-start'
      : columns === 'double'
        ? 'lg:grid-cols-2'
        : '';
  return (
    <div
      className={`grid grid-cols-1 gap-4 ${gridColsClass}`}
      role="status"
      aria-busy="true"
      aria-label="Loading warehouses"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <SkeletonBox className="h-6 w-20 rounded-md" />
                <SkeletonBox className="h-6 w-16 rounded-full" />
              </div>
              {showEditAction && <SkeletonBox className="h-8 w-16 rounded-lg" />}
            </div>
            <SkeletonBox className="h-6 w-48 max-w-full" />
            <DonutSummarySkeleton />
            <SkeletonBox className="h-6 w-32 rounded-lg" />
          </div>

          <div className="space-y-3 pt-2 border-t border-[#E5E9EF] dark:border-[#2A2F38]">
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
};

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
            className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-4"
          >
            <div className="flex items-center gap-2">
              <SkeletonBox className="h-5 w-20 rounded-md" />
              <SkeletonBox className="h-5 w-16 rounded-full" />
            </div>
            <div className="space-y-2">
              <SkeletonBox className="h-6 w-44" />
              <SkeletonBox className="h-4 w-32" />
            </div>
            <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex items-center justify-between gap-2">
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
        className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-[#F7F8F7] dark:bg-[#13161B]"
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
 * Commodity catalogue 2-column card grid skeleton matching CommoditiesPage layout.
 */
export const CommoditiesPageSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div
    className="grid grid-cols-1 md:grid-cols-2 gap-4"
    role="status"
    aria-busy="true"
    aria-label="Loading commodities"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4"
      >
        <div className="space-y-2">
          <SkeletonBox className="h-5 w-16 rounded-full" />
          <SkeletonBox className="h-6 w-40" />
        </div>
        <div className="pt-3 border-t border-[#E5E9EF] dark:border-[#2A2F38] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <SkeletonBox className="h-3.5 w-3.5 rounded shrink-0" />
            <SkeletonBox className="h-3.5 w-36" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-8 w-16 rounded-lg" />
            <SkeletonBox className="h-8 w-24 rounded-lg" />
          </div>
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
    className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]"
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
    className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]"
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
 * Compact review timeline shimmer while fetching submission review history.
 */
export const ReviewHistoryRowsSkeleton: React.FC<{ count?: number }> = ({ count = 2 }) => (
  <div className="space-y-2.5 py-1" role="status" aria-busy="true" aria-label="Loading review history">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="flex items-center justify-between gap-3 border-l-2 border-[#258DB1]/30 pl-3"
      >
        <SkeletonBox className="h-3.5 w-28" />
        <SkeletonBox className="h-3 w-24" />
      </div>
    ))}
  </div>
);

/**
 * Full master-detail skeleton for initial load on StockApprovalsPage and EmployeeSubmissionsPage.
 */
export const SubmissionsMasterDetailSkeleton: React.FC<{
  variant?: 'approvals' | 'submissions';
}> = ({ variant = 'submissions' }) => (
  <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading submissions workspace">
    {variant === 'approvals' ? (
      <div className="flex flex-wrap items-center gap-3 border-b border-[#E5E9EF] pb-3 dark:border-[#2A2F38]">
        <SkeletonBox className="h-9 w-36 rounded-md" />
        <div className="ml-auto flex flex-wrap gap-2">
          <SkeletonBox className="h-9 w-44 rounded-md" />
          <SkeletonBox className="h-9 w-36 rounded-md" />
        </div>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[#E5E9EF] dark:border-[#2A2F38] pb-4">
        <SkeletonBox className="h-9 w-44 rounded-lg" />
        <SkeletonBox className="h-9 w-36 rounded-lg" />
        <SkeletonBox className="h-9 w-36 rounded-lg" />
        <SkeletonBox className="ml-auto h-4 w-24" />
      </div>
    )}
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.95fr)] lg:items-start">
      <div className="rounded-2xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-32" />
          <SkeletonBox className="h-4 w-8" />
        </div>
        <SubmissionListRowsSkeleton count={4} />
      </div>
      <div className="hidden lg:block rounded-2xl border border-[#E5E9EF] dark:border-[#2A2F38] bg-white dark:bg-[#181B20] overflow-hidden">
        <div className="border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-36" />
        </div>
        <SubmissionDetailSkeleton />
      </div>
    </div>
  </div>
);

/**
 * Unified Stock History skeleton matching StockHistoryPage desktop filters, mobile filter bar, and split entries view.
 */
export const StockHistoryPageSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading stock history">
    {/* Mobile & Medium Filter Bar Skeleton (< lg) */}
    <div className="lg:hidden">
      <SkeletonBox className="h-10 w-28 rounded-xl" />
    </div>

    {/* Desktop Multi-Row Filters Panel Skeleton (lg+) */}
    <div className="hidden lg:block space-y-4 rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
      <div className="grid grid-cols-3 xl:grid-cols-6 gap-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="space-y-1.5">
            <SkeletonBox className="h-3.5 w-20" />
            <SkeletonBox className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-3 border-t border-[#E5E9EF] pt-3 dark:border-[#2A2F38]">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="space-y-1.5">
            <SkeletonBox className="h-3.5 w-20" />
            <SkeletonBox className="h-10 w-full rounded-lg" />
          </div>
        ))}
        <div className="flex items-end justify-end">
          <SkeletonBox className="h-10 w-28 rounded-lg" />
        </div>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,0.9fr)] lg:items-start">
      <div className="rounded-2xl border border-[#D7DEE7] dark:border-[#323843] bg-white dark:bg-[#181B20] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-28" />
          <SkeletonBox className="h-4 w-8" />
        </div>
        <SubmissionListRowsSkeleton count={5} />
      </div>
      <div className="hidden lg:block rounded-2xl border border-[#D7DEE7] dark:border-[#323843] bg-white dark:bg-[#181B20] overflow-hidden">
        <div className="border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-32" />
        </div>
        <SubmissionDetailSkeleton />
      </div>
    </div>
  </div>
);

/**
 * Warehouse transaction history cards skeleton used inside OwnerWarehouseDetailsPage during Stage 2 loading and filter updates.
 */
export const WarehouseTransactionHistorySkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading stock transaction history">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-xl border border-[#E5E9EF] bg-white p-4 dark:border-[#2A2F38] dark:bg-[#181B20] space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBox className="h-4 w-24" />
              <SkeletonBox className="h-5 w-20 rounded-full" />
              <SkeletonBox className="h-5 w-16 rounded-full" />
            </div>
            <SkeletonBox className="h-3.5 w-24" />
          </div>
          <div className="space-y-1.5 text-right">
            <SkeletonBox className="h-3.5 w-28 ml-auto" />
            <SkeletonBox className="h-3 w-20 ml-auto" />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 pt-1">
          <SkeletonBox className="h-4 w-28" />
          <SkeletonBox className="h-4 w-32" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * Shared Scoped Stock History skeleton matching ScopedStockHistorySection on mobile/medium (< lg) and desktop (lg+).
 */
export const ScopedStockHistorySkeleton: React.FC = () => (
  <section className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-1.5">
        <SkeletonBox className="h-5 w-48 max-w-full" />
        <SkeletonBox className="h-3.5 w-64 max-w-full" />
      </div>
      <div className="flex gap-2">
        <SkeletonBox className="h-9 w-24 sm:w-28 rounded-lg" />
        <SkeletonBox className="h-9 w-24 sm:w-28 rounded-lg" />
      </div>
    </div>
    {/* Compact Mobile/Medium Filter Trigger (< lg) */}
    <div className="lg:hidden">
      <SkeletonBox className="h-10 w-28 rounded-xl" />
    </div>
    {/* Desktop Multi-Column Filters (lg+) */}
    <div className="hidden lg:grid grid-cols-4 gap-3">
      <SkeletonBox className="h-10 w-full rounded-lg" />
      <SkeletonBox className="h-10 w-full rounded-lg" />
      <SkeletonBox className="h-10 w-full rounded-lg" />
      <SkeletonBox className="h-10 w-28 rounded-lg ml-auto" />
    </div>
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)] lg:items-start">
      <div className="rounded-2xl border border-[#E5E9EF] dark:border-[#2A2F38] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-28" />
          <SkeletonBox className="h-4 w-8" />
        </div>
        <SubmissionListRowsSkeleton count={3} />
      </div>
      <div className="hidden lg:block rounded-2xl border border-[#E5E9EF] dark:border-[#2A2F38] overflow-hidden">
        <div className="border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 py-3">
          <SkeletonBox className="h-4 w-32" />
        </div>
        <SubmissionDetailSkeleton />
      </div>
    </div>
  </section>
);

/**
 * Owner single-warehouse stock details + progressive transaction history skeleton matching OwnerWarehouseDetailsPage.
 */
export const OwnerWarehouseDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading warehouse stock details">
    {/* Warehouse Stock Details + Storage Capacity Donut Card */}
    <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2.5 flex-1">
              <SkeletonBox className="h-7 w-40 max-w-full" />
              <div className="flex flex-wrap items-center gap-2">
                <SkeletonBox className="h-6 w-20 rounded-md" />
                <SkeletonBox className="h-6 w-16 rounded-full" />
                <SkeletonBox className="h-4 w-32" />
              </div>
              <SkeletonBox className="h-4 w-48 max-w-full" />
            </div>
            <SkeletonBox className="h-10 w-10 rounded-lg shrink-0" />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3.5 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <SkeletonBox className="h-3.5 w-28" />
                  <SkeletonBox className="h-5 w-6" />
                </div>
                <SkeletonBox className="h-3.5 w-24" />
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-[#E5E9EF] pt-4 dark:border-[#2A2F38] lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0 space-y-4">
          <SkeletonBox className="h-5 w-36" />
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div
              aria-hidden="true"
              className="relative w-28 h-28 shrink-0 rounded-full p-3 dhaanya-shimmer mx-auto sm:mx-0"
            >
              <div className="w-full h-full rounded-full bg-white dark:bg-[#181B20]" />
            </div>
            <div className="flex-1 grid grid-cols-1 gap-2.5">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-1.5"
                >
                  <SkeletonBox className="h-3 w-28" />
                  <SkeletonBox className="h-5 w-20" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>

    {/* Current Stock Distribution Card */}
    <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5">
        <SkeletonBox className="h-5 w-5 rounded" />
        <SkeletonBox className="h-5 w-36" />
      </div>
      <CurrentStockBarsSkeleton count={3} />
    </section>

    {/* Scoped Stock Transaction History Card */}
    <ScopedStockHistorySkeleton />
  </div>
);

/**
 * Owner single-commodity detail skeleton matching OwnerCommodityDetailsPage layout.
 */
export const OwnerCommodityDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading commodity details">
    {/* PageHeader Shimmer */}
    <div className="space-y-2">
      <div className="inline-block w-8 h-1 bg-[#F4B51B]/70 rounded-full" />
      <div className="flex flex-wrap items-center gap-3">
        <SkeletonBox className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl shrink-0" />
        <SkeletonBox className="h-8 w-44 sm:w-60" />
        <SkeletonBox className="h-6 w-20 rounded-full" />
      </div>
      <SkeletonBox className="h-4 w-72 max-w-full" />
    </div>

    {/* Metadata Strip */}
    <div className="flex flex-wrap items-center gap-4">
      <SkeletonBox className="h-4 w-36" />
      <SkeletonBox className="h-4 w-44" />
    </div>

    {/* Warehouse Distribution Summary Card */}
    <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <SkeletonBox className="h-5 w-5 rounded" />
          <SkeletonBox className="h-5 w-44 max-w-full" />
        </div>
        <SkeletonBox className="h-5 w-20" />
      </div>
      <CurrentStockBarsSkeleton count={3} />
    </section>

    {/* Scoped Stock History */}
    <ScopedStockHistorySkeleton />
  </div>
);

/**
 * Owner single-employee detail skeleton matching OwnerEmployeeDetailsPage layout.
 */
export const OwnerEmployeeDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading employee details">
    {/* PageHeader + Paycheck Action Shimmer */}
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <div className="space-y-2">
        <div className="inline-block w-8 h-1 bg-[#F4B51B]/70 rounded-full" />
        <div className="flex flex-wrap items-center gap-3">
          <SkeletonBox className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl shrink-0" />
          <SkeletonBox className="h-8 w-44 sm:w-56" />
          <SkeletonBox className="h-6 w-20 rounded-full" />
        </div>
        <SkeletonBox className="h-4 w-72 max-w-full" />
      </div>
      <SkeletonBox className="h-10 w-36 rounded-xl shrink-0" />
    </div>

    {/* Employee Details Grid + Assigned Warehouses */}
    <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-6 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-4 py-3 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-2"
          >
            <SkeletonBox className="h-3 w-20" />
            <SkeletonBox className="h-4 w-28" />
          </div>
        ))}
      </div>
      <div className="border-t border-[#E5E9EF] pt-3.5 dark:border-[#2A2F38] space-y-2">
        <SkeletonBox className="h-3.5 w-36" />
        <div className="flex flex-wrap gap-2">
          <SkeletonBox className="h-8 w-40 rounded-lg" />
          <SkeletonBox className="h-8 w-36 rounded-lg" />
        </div>
      </div>
    </section>

    {/* Scoped Stock History */}
    <ScopedStockHistorySkeleton />
  </div>
);

/**
 * Owner Stock Movement direct entry skeleton matching StockDirectEntryForm card layout.
 */
export const OwnerStockMovementSkeleton: React.FC = () => (
  <div
    className="rounded-2xl border border-[#E5E9EF] bg-white p-5 shadow-xs dark:border-[#2A2F38] dark:bg-[#181B20] sm:p-6 space-y-5"
    role="status"
    aria-busy="true"
    aria-label="Loading stock movement form"
  >
    <div className="space-y-1.5">
      <SkeletonBox className="h-5 w-40" />
      <SkeletonBox className="h-3.5 w-72 max-w-full" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="space-y-1.5">
          <SkeletonBox className="h-3.5 w-24" />
          <SkeletonBox className="h-10 w-full rounded-lg" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {[0, 1, 2].map((idx) => (
        <div key={idx} className="space-y-1.5">
          <SkeletonBox className="h-3.5 w-28" />
          <SkeletonBox className="h-10 w-full rounded-lg" />
        </div>
      ))}
    </div>
    <div className="border-t border-[#E5E9EF] pt-4 dark:border-[#2A2F38] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <SkeletonBox className="h-4 w-32" />
        <SkeletonBox className="h-8 w-24 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
        {[0, 1, 2, 3, 4].map((idx) => (
          <SkeletonBox key={idx} className="h-10 w-full rounded-lg" />
        ))}
      </div>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <SkeletonBox className="h-16 w-full rounded-xl" />
      <SkeletonBox className="h-16 w-full rounded-xl" />
    </div>
    <SkeletonBox className="h-20 w-full rounded-lg" />
    <SkeletonBox className="h-10 w-36 rounded-lg" />
  </div>
);

/**
 * Employee Dashboard skeleton matching EmployeeLandingPage across small, medium, and large screens.
 */
export const EmployeeDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading employee dashboard">
    {/* Welcome & Identity Banner */}
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SkeletonBox className="h-6 w-24 rounded-full" />
        <SkeletonBox className="h-6 w-20 rounded-full" />
      </div>
      <SkeletonBox className="h-7 w-64 max-w-full" />
    </div>

    {/* Overall Stock Overview KPIs */}
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SkeletonBox className="h-5 w-5 rounded" />
        <SkeletonBox className="h-6 w-48" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-2.5"
          >
            <SkeletonBox className="h-3.5 w-28" />
            <SkeletonBox className="h-8 w-24" />
          </div>
        ))}
      </div>
    </div>

    {/* Commodity-wise Stock Summary Card */}
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-7 shadow-xs space-y-4">
      <div className="space-y-2">
        <div className="inline-block w-8 h-1 bg-[#F4B51B]/70 rounded-full" />
        <SkeletonBox className="h-6 w-52 max-w-full" />
        <SkeletonBox className="h-4 w-72 max-w-full" />
      </div>
      <div className="space-y-3">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <SkeletonBox className="h-5 w-40" />
              <SkeletonBox className="h-5 w-24" />
            </div>
            <SkeletonBox className="h-2 w-full rounded-full" />
            <div className="flex flex-wrap gap-2">
              <SkeletonBox className="h-7 w-36 rounded-lg" />
              <SkeletonBox className="h-7 w-32 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>

    {/* Warehouse-wise Stock Cards */}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {[0, 1].map((idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2 flex-1">
              <div className="flex gap-2">
                <SkeletonBox className="h-5 w-20 rounded-md" />
                <SkeletonBox className="h-4 w-28" />
              </div>
              <SkeletonBox className="h-6 w-44 max-w-full" />
            </div>
            <SkeletonBox className="h-6 w-20" />
          </div>
          <SkeletonBox className="h-2 w-full rounded-full" />
          <DonutSummarySkeleton />
        </div>
      ))}
    </div>
  </div>
);

/**
 * Employee single-warehouse stock dashboard skeleton matching EmployeeWarehouseDashboardPage layout.
 */
export const EmployeeWarehouseDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading warehouse stock">
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="space-y-3 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBox className="h-6 w-20 rounded-md" />
          <SkeletonBox className="h-6 w-16 rounded-full" />
          <SkeletonBox className="h-6 w-32 rounded-lg" />
        </div>
        <div className="flex items-center gap-3">
          <SkeletonBox className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl shrink-0" />
          <SkeletonBox className="h-8 w-52 max-w-full" />
        </div>
        <SkeletonBox className="h-4 w-64 max-w-full" />
      </div>
      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <SkeletonBox className="h-10 w-24 rounded-xl" />
        <SkeletonBox className="h-10 w-36 rounded-xl" />
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
      {[0, 1, 2, 3, 4].map((idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-2"
        >
          <SkeletonBox className="h-3.5 w-24" />
          <SkeletonBox className="h-7 w-24" />
        </div>
      ))}
    </div>

    <DonutSummarySkeleton />

    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <SkeletonBox className="h-9 w-9 rounded-xl shrink-0" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-5 w-44" />
            <SkeletonBox className="h-3.5 w-56 max-w-full" />
          </div>
        </div>
        <SkeletonBox className="h-8 w-28 rounded-lg" />
      </div>
      <div className="space-y-2.5">
        <SkeletonBox className="h-11 w-full rounded-xl" />
        <SkeletonBox className="h-11 w-full rounded-xl" />
        <SkeletonBox className="h-11 w-full rounded-xl" />
      </div>
    </div>

    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs space-y-4">
      <div className="flex items-center gap-2.5">
        <SkeletonBox className="h-9 w-9 rounded-xl shrink-0" />
        <SkeletonBox className="h-5 w-48" />
      </div>
      <SubmissionListRowsSkeleton count={2} />
    </div>
  </div>
);

/**
 * Employee Stock Movement workspace skeleton (live stock strip + single-column movement entry card).
 */
export const StockMovementPageSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading stock movement form">
    {/* Live Stock Strip for Selected Warehouse */}
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SkeletonBox className="h-4 w-48" />
        <SkeletonBox className="h-4 w-32" />
      </div>
      <div className="flex flex-wrap gap-2">
        <SkeletonBox className="h-8 w-36 rounded-xl" />
        <SkeletonBox className="h-8 w-32 rounded-xl" />
        <SkeletonBox className="h-8 w-40 rounded-xl" />
      </div>
    </div>

    {/* Stock Movement Entry Form Card */}
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
          <SkeletonBox className="h-3.5 w-24" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <SkeletonBox className="h-3.5 w-28" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <SkeletonBox className="h-3.5 w-28" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <SkeletonBox className="h-3.5 w-32" />
          <SkeletonBox className="h-10 w-full rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SkeletonBox className="h-10 w-full rounded-xl" />
        <SkeletonBox className="h-10 w-full rounded-xl" />
        <SkeletonBox className="h-10 w-full rounded-xl" />
      </div>

      <div className="border-t border-[#E5E9EF] dark:border-[#2A2F38] pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <SkeletonBox className="h-4 w-36" />
          <SkeletonBox className="h-8 w-24 rounded-lg" />
        </div>
        <SkeletonBox className="h-28 w-full rounded-xl" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SkeletonBox className="h-16 w-full rounded-xl" />
        <SkeletonBox className="h-16 w-full rounded-xl" />
        <SkeletonBox className="h-16 w-full rounded-xl" />
      </div>

      <SkeletonBox className="h-20 w-full rounded-xl" />
      <div className="flex justify-end">
        <SkeletonBox className="h-11 w-44 rounded-xl" />
      </div>
    </div>
  </div>
);

/**
 * Centered DhaanyaOS circular workspace loader shown during authentication / role verification
 * until the navigation chrome (top navbar + bottom dock / sidebar) is ready to mount.
 */
export const WorkspaceLoadingScreen: React.FC<{ label?: string }> = ({ label }) => {
  const lightGradId = React.useId();
  const darkGradId = React.useId();

  return (
    <div
      className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] flex flex-col items-center justify-center px-6 text-center transition-colors duration-200"
      role="status"
      aria-busy="true"
      aria-label={label || 'Loading workspace'}
    >
      <div className="relative flex h-24 w-24 items-center justify-center">
        <svg
          aria-hidden="true"
          viewBox="0 0 96 96"
          fill="none"
          className="absolute inset-0 h-full w-full animate-spin"
        >
          <defs>
            <linearGradient id={lightGradId} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#258DB1" />
              <stop offset="100%" stopColor="#15548A" />
            </linearGradient>
            <linearGradient id={darkGradId} x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#D4A039" />
              <stop offset="100%" stopColor="#F4C452" />
            </linearGradient>
          </defs>
          <circle
            cx="48"
            cy="48"
            r="44"
            strokeWidth="3.5"
            className="stroke-[#15548A]/12 dark:stroke-[#2A2F38]"
          />
          <circle
            cx="48"
            cy="48"
            r="44"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray="138 277"
            stroke={`url(#${lightGradId})`}
            className="block dark:hidden"
          />
          <circle
            cx="48"
            cy="48"
            r="44"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray="138 277"
            stroke={`url(#${darkGradId})`}
            className="hidden dark:block"
          />
        </svg>
        <div className="flex h-16 w-16 items-center justify-center rounded-full border border-[#E5E9EF] bg-white shadow-sm dark:border-[#2A2F38] dark:bg-[#181B20]">
          <img
            src="/brand/dhaanyaos-logo.png"
            alt="DhaanyaOS"
            className="h-10 w-10 object-contain block dark:hidden"
          />
          <img
            src="/brand/dhaanyaos-logo-dark.png"
            alt="DhaanyaOS"
            className="h-10 w-10 rounded-lg object-contain hidden dark:block"
          />
        </div>
      </div>

      <span className="mt-5 text-lg font-black tracking-[-0.025em] text-[#15548A] dark:text-white leading-none select-none">
        DhaanyaOS
      </span>
      {label && (
        <p className="mt-2 text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#9CA3AF]">
          {label}
        </p>
      )}
    </div>
  );
};

/**
 * Full-screen workspace shell skeleton matching updated navbar (< lg vs lg+), sidebar (lg+), and bottom dock (< lg).
 */
export const RouteGateSkeleton: React.FC<{ label?: string }> = ({ label }) => (
  <div
    className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] flex flex-col"
    role="status"
    aria-busy="true"
    aria-label={label || 'Loading DhaanyaOS'}
  >
    {/* Top Header Bar Skeleton */}
    <div className="h-16 bg-white dark:bg-[#181B20] border-b border-[#E5E9EF] dark:border-[#2A2F38] px-3.5 sm:px-6 md:px-8 flex items-center justify-between gap-2 sm:gap-3">
      <div className="flex items-center gap-2.5 sm:gap-4">
        <img
          src="/brand/dhaanyaos-logo.png"
          alt="DhaanyaOS"
          className="h-8 w-8 rounded-lg object-contain block dark:hidden"
        />
        <img
          src="/brand/dhaanyaos-logo-dark.png"
          alt="DhaanyaOS"
          className="h-8 w-8 rounded-lg object-contain hidden dark:block"
        />
        <SkeletonBox className="h-5 w-24" />
        <div className="hidden lg:block h-5 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
        <SkeletonBox className="hidden lg:block h-7 w-32 rounded-lg" />
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        <SkeletonBox className="h-7 w-24 sm:w-28 rounded-full" />
        <SkeletonBox className="h-9 w-9 rounded-full lg:hidden" />
        <div className="hidden lg:flex items-center gap-3">
          <SkeletonBox className="h-8 w-36 rounded-lg" />
          <SkeletonBox className="h-8 w-16 rounded-lg" />
        </div>
      </div>
    </div>

    <div className="flex-1 flex">
      {/* Sidebar Skeleton on Desktop (lg+) */}
      <aside className="hidden lg:flex w-60 shrink-0 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] bg-white dark:bg-[#181B20] border-r border-[#E5E9EF] dark:border-[#2A2F38] p-3 flex-col justify-between">
        <div className="space-y-2 pt-2">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <SkeletonBox key={idx} className="h-10 w-full rounded-xl" />
          ))}
        </div>
        <div className="p-2.5 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] flex items-center gap-2.5">
          <SkeletonBox className="h-9 w-9 rounded-full shrink-0" />
          <div className="space-y-1.5 flex-1">
            <SkeletonBox className="h-3.5 w-24" />
            <SkeletonBox className="h-3 w-16" />
          </div>
        </div>
      </aside>

      {/* Main Content Skeleton */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 pt-5 pb-24 sm:px-6 sm:pt-6 sm:pb-24 md:px-8 md:pt-8 md:pb-28 lg:py-8 space-y-6">
        <OwnerDashboardSkeleton />
        {label && (
          <p className="text-center text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#9CA3AF]">
            {label}
          </p>
        )}
      </main>
    </div>

    {/* Bottom Navigation Dock Skeleton (< lg) */}
    <div className="fixed bottom-0 inset-x-0 h-[64px] border-t border-[#CBD5E1]/90 bg-white/95 dark:border-[#323843] dark:bg-[#14171D]/95 px-2 flex items-center justify-around lg:hidden">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="flex flex-col items-center gap-1">
          <SkeletonBox className="h-5 w-5 rounded-md" />
          <SkeletonBox className="h-2.5 w-12 rounded" />
        </div>
      ))}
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
      <p className="text-center text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">{label}</p>
    )}
  </div>
);

/**
 * Progressive loading state for the owner dashboard's warehouse summary and commodity stock overview.
 */
export const DashboardStockOverviewSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading stock overview">
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6">
      <div className="space-y-3 flex-1">
        <div className="flex items-center gap-2.5">
          <SkeletonBox className="h-9 w-9 rounded-lg shrink-0" />
          <SkeletonBox className="h-5 w-44" />
        </div>
        <SkeletonBox className="h-4 w-64 max-w-full" />
        <div className="flex flex-wrap items-center gap-6 pt-2">
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-20" />
          </div>
          <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-20" />
          </div>
          <div className="hidden sm:block h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
          <div className="hidden sm:block space-y-1.5">
            <SkeletonBox className="h-7 w-20" />
            <SkeletonBox className="h-3 w-24" />
          </div>
        </div>
      </div>
      <SkeletonBox className="h-11 w-full sm:w-44 rounded-xl shrink-0" />
    </div>

    <div className="rounded-2xl border border-[#E5E9EF] bg-white p-5 shadow-xs dark:border-[#2A2F38] dark:bg-[#181B20] sm:p-7">
      <div className="mb-5 space-y-3">
        <div className="flex items-center gap-3">
          <SkeletonBox className="h-10 w-10 sm:h-11 sm:w-11 rounded-2xl shrink-0" />
          <SkeletonBox className="h-6 w-60 max-w-full" />
        </div>
        <SkeletonBox className="h-4 w-80 max-w-full" />
        <div className="flex flex-wrap gap-2 pt-1">
          {[0, 1, 2, 3, 4].map((pill) => (
            <SkeletonBox key={pill} className="h-7 w-24 rounded-full" />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-[#E5E9EF] p-4 dark:border-[#2A2F38] sm:p-5">
          <SkeletonBox className="h-5 w-52 max-w-full" />
          <SkeletonBox className="h-4 w-72 max-w-full" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <SkeletonBox className="h-4 w-32 max-w-[60%]" />
                <SkeletonBox className="h-4 w-20" />
              </div>
              <SkeletonBox className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
        <div className="hidden lg:block space-y-4 rounded-xl border border-[#E5E9EF] p-4 dark:border-[#2A2F38] sm:p-5">
          <SkeletonBox className="h-5 w-52 max-w-full" />
          <SkeletonBox className="h-4 w-72 max-w-full" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <SkeletonBox className="h-4 w-32 max-w-[60%]" />
                <SkeletonBox className="h-4 w-20" />
              </div>
              <SkeletonBox className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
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

/**
 * Stock Reports detail pane shimmer matching KPI cards, ending stock balances table, and movements list.
 */
export const StockReportDetailSkeleton: React.FC = () => (
  <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]" role="status" aria-busy="true" aria-label="Loading report details">
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <SkeletonBox className="h-5 w-40" />
        <SkeletonBox className="h-5 w-24 rounded-full" />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-1.5">
            <SkeletonBox className="h-3 w-20" />
            <SkeletonBox className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
    <div className="p-4 space-y-2.5">
      <SkeletonBox className="h-4 w-48" />
      <SkeletonBox className="h-9 w-full rounded-lg" />
      <SkeletonBox className="h-9 w-full rounded-lg" />
    </div>
    <div className="p-4 space-y-2.5">
      <SkeletonBox className="h-4 w-44" />
      <SkeletonBox className="h-12 w-full rounded-lg" />
      <SkeletonBox className="h-12 w-full rounded-lg" />
    </div>
  </div>
);

/**
 * Stock Reports workspace skeleton matching split reports list/detail view.
 */
export const StockReportsPageSkeleton: React.FC = () => (
  <div className="space-y-5" role="status" aria-busy="true" aria-label="Loading stock reports">
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(360px,1.05fr)] lg:items-start">
      <div className="rounded-2xl border border-[#D7DEE7] bg-white dark:border-[#323843] dark:bg-[#181B20] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
          <SkeletonBox className="h-4 w-32" />
          <SkeletonBox className="h-4 w-8" />
        </div>
        <div className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38]">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <SkeletonBox className="h-5 w-36" />
                <SkeletonBox className="h-5 w-20 rounded-full" />
              </div>
              <SkeletonBox className="h-3.5 w-48" />
              <div className="flex flex-wrap gap-2">
                <SkeletonBox className="h-8 w-28 rounded-lg" />
                <SkeletonBox className="h-8 w-28 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="hidden lg:block rounded-2xl border border-[#D7DEE7] bg-white dark:border-[#323843] dark:bg-[#181B20] overflow-hidden">
        <div className="border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
          <SkeletonBox className="h-4 w-28" />
        </div>
        <StockReportDetailSkeleton />
      </div>
    </div>
  </div>
);

/**
 * Progressive loading skeleton shared across Platform Admin & Super Admin portal pages.
 */
export const AdminSectionSkeleton: React.FC = () => (
  <div className="space-y-4" role="status" aria-busy="true" aria-label="Loading admin view">
    <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-[#D7DEE7] bg-white p-4 dark:border-[#323843] dark:bg-[#181B20] space-y-2.5"
        >
          <SkeletonBox className="h-3.5 w-20" />
          <SkeletonBox className="h-7 w-14" />
          <SkeletonBox className="h-3 w-28" />
        </div>
      ))}
    </div>
    <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 dark:border-[#323843] dark:bg-[#181B20] space-y-3">
      {[0, 1, 2, 3].map((idx) => (
        <div key={idx} className="flex items-center justify-between gap-3 py-2">
          <div className="space-y-1.5 flex-1">
            <SkeletonBox className="h-4 w-48 max-w-full" />
            <SkeletonBox className="h-3 w-72 max-w-full" />
          </div>
          <SkeletonBox className="h-6 w-20 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  </div>
);
