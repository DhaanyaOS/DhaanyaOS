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
 * Owner Overview Dashboard skeleton (Business identity + metadata grid + warehouse summary card).
 */
export const OwnerDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading dashboard">
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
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
            className="p-4 rounded-xl bg-[#F7F8F7] dark:bg-[#13161B] border border-[#E5E9EF] dark:border-[#2A2F38] space-y-2.5"
          >
            <SkeletonBox className="h-3.5 w-24" />
            <SkeletonBox className="h-5 w-32" />
          </div>
        ))}
      </div>
    </div>

    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-6 sm:p-8 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-6">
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
          <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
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
        className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-5 space-y-4"
      >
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
            <SkeletonBox className="h-3.5 w-24" />
            <CurrentStockBarsSkeleton count={2} />
          </div>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-1">
            {[0, 1].map((stat) => (
              <div
                key={stat}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
              >
                <SkeletonBox className="h-4 w-28" />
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
        className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col justify-between gap-4"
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
              <SkeletonBox className="h-7 w-40" />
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

    {/* Stock Transaction History Card */}
    <section className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20] sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <SkeletonBox className="h-5 w-48" />
          <SkeletonBox className="h-3.5 w-64 max-w-full" />
        </div>
        <div className="flex gap-2">
          <SkeletonBox className="h-9 w-28 rounded-lg" />
          <SkeletonBox className="h-9 w-28 rounded-lg" />
        </div>
      </div>
      <div className="lg:hidden">
        <SkeletonBox className="h-10 w-28 rounded-xl" />
      </div>
      <div className="hidden lg:grid grid-cols-4 gap-3">
        <SkeletonBox className="h-10 w-full rounded-lg" />
        <SkeletonBox className="h-10 w-full rounded-lg" />
        <SkeletonBox className="h-10 w-full rounded-lg" />
        <SkeletonBox className="h-10 w-28 rounded-lg ml-auto" />
      </div>
      <WarehouseTransactionHistorySkeleton count={3} />
    </section>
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
 * Employee Dashboard skeleton (KPI cards + assigned warehouse overview cards).
 */
export const EmployeeDashboardSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading employee dashboard">
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 shadow-xs space-y-2.5"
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
 * Employee single-warehouse stock dashboard skeleton matching EmployeeWarehouseDashboardPage layout.
 */
export const EmployeeWarehouseDetailSkeleton: React.FC = () => (
  <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading warehouse stock">
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
      <div className="space-y-3 flex-1">
        <div className="flex items-center gap-2">
          <SkeletonBox className="h-6 w-20 rounded-md" />
          <SkeletonBox className="h-6 w-16 rounded-full" />
        </div>
        <SkeletonBox className="h-7 w-56" />
        <SkeletonBox className="h-4 w-64 max-w-full" />
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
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
      <div className="flex items-center justify-between gap-3">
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
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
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
    <div className="bg-white dark:bg-[#181B20] border border-[#E5E9EF] dark:border-[#2A2F38] rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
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
    className="min-h-screen bg-[#F7F8F7] dark:bg-[#0F1115] flex flex-col"
    role="status"
    aria-busy="true"
    aria-label={label || 'Loading DhaanyaOS'}
  >
    {/* Top Header Bar Skeleton */}
    <div className="h-16 bg-white dark:bg-[#181B20] border-b border-[#E5E9EF] dark:border-[#2A2F38] px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <img
          src="/brand/dhaanyaos-logo.png"
          alt="DhaanyaOS"
          className="h-9 w-9 rounded-xl object-contain block dark:hidden"
        />
        <img
          src="/brand/dhaanyaos-logo-dark.png"
          alt="DhaanyaOS"
          className="h-9 w-9 rounded-xl object-contain hidden dark:block"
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
      <aside className="hidden lg:flex w-64 shrink-0 bg-white dark:bg-[#181B20] border-r border-[#E5E9EF] dark:border-[#2A2F38] p-4 flex-col justify-between">
        <div className="space-y-2.5 pt-2">
          <div className="h-1 w-8 bg-[#F4B51B]/70 rounded-full mb-4" />
          {[0, 1, 2, 3].map((idx) => (
            <SkeletonBox key={idx} className="h-10 w-full rounded-xl" />
          ))}
        </div>
        <div className="p-3 rounded-xl border border-[#E5E9EF] dark:border-[#2A2F38] flex items-center gap-3">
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
          <p className="text-center text-xs font-semibold tracking-wider uppercase text-[#64748B] dark:text-[#9CA3AF]">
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
      <p className="text-center text-xs font-medium text-[#64748B] dark:text-[#9CA3AF]">{label}</p>
    )}
  </div>
);

/**
 * Progressive loading state for the owner dashboard's warehouse and commodity stock overview.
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
        <div className="flex items-center gap-6 pt-2">
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
          <div className="h-8 w-px bg-[#E5E9EF] dark:bg-[#2A2F38]" />
          <div className="space-y-1.5">
            <SkeletonBox className="h-7 w-12" />
            <SkeletonBox className="h-3 w-24" />
          </div>
        </div>
      </div>
      <SkeletonBox className="h-10 w-44 rounded-xl shrink-0" />
    </div>

    <div className="rounded-2xl border border-[#E5E9EF] bg-white p-5 shadow-xs dark:border-[#2A2F38] dark:bg-[#181B20] sm:p-7">
      <div className="mb-5 space-y-2">
        <SkeletonBox className="h-6 w-64 max-w-full" />
        <SkeletonBox className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((panel) => (
          <div key={panel} className="space-y-4 rounded-xl border border-[#E5E9EF] p-4 dark:border-[#2A2F38] sm:p-5">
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
