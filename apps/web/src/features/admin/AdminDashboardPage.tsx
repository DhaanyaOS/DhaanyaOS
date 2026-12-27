import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard,
  RefreshCw,
  Building2,
  UsersRound,
  Warehouse as WarehouseIcon,
  Wheat,
  Activity,
  AlertTriangle,
  Cpu,
  MessageSquare,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import { ROUTES } from '../../lib/routes';
import { AdminOverviewResponse, getAdminOverview } from '../../lib/adminApi';

export const AdminDashboardPage: React.FC = () => {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await getAdminOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform overview.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LayoutDashboard className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Platform Overview"
        subtitle="Tenant adoption, Render API runtime health, and IST report scheduler telemetry."
        actions={
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B36] hover:border-[#15548A] disabled:opacity-50 dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#ECEEF2] dark:hover:border-[#525B6B]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        }
      />

      {loading ? (
        <AdminSectionSkeleton />
      ) : error ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-5 text-xs sm:text-sm text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200 space-y-3"
        >
          <p className="font-bold">{error}</p>
          <button
            type="button"
            onClick={() => void loadOverview(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#15548A] px-3.5 py-2 text-xs font-bold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : data ? (
        <div className="space-y-6 dhaanya-page-enter">
          {/* Active Incidents Alert */}
          {data.activeIncidents.length > 0 && (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-xs text-red-900 dark:border-red-800/70 dark:bg-red-950/30 dark:text-red-200 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
                <span>{data.activeIncidents.length} Open Security Incident(s) Requiring Attention</span>
              </div>
              {data.activeIncidents.map((inc) => (
                <p key={inc.id}>
                  <strong>{inc.severity}</strong>: {inc.title} — DPB 72h due:{' '}
                  {new Date(inc.dpb_notification_due_at).toLocaleString()}
                </p>
              ))}
            </div>
          )}

          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                <span>Businesses</span>
                <Building2 className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums">{data.metrics.totalBusinesses}</p>
              <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                Active: {data.metrics.statusCounts.ACTIVE} · Sandbox: {data.metrics.statusCounts.SANDBOX}
              </p>
            </div>

            <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                <span>Active Users</span>
                <UsersRound className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums">
                {data.metrics.activeOwners + data.metrics.activeEmployees}
              </p>
              <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                Owners: {data.metrics.activeOwners} · Staff: {data.metrics.activeEmployees}
              </p>
            </div>

            <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                <span>Warehouses & Items</span>
                <WarehouseIcon className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums">{data.metrics.totalWarehouses}</p>
              <p className="mt-1 flex items-center gap-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                <Wheat className="h-3 w-3" />
                <span>{data.metrics.totalCommodities} commodities</span>
              </p>
            </div>

            <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
              <div className="flex items-center justify-between text-xs font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                <span>24h Activity</span>
                <Activity className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
              </div>
              <p className="mt-2 text-2xl font-black tabular-nums">{data.metrics.submissionsLast24h}</p>
              <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                Errors: {data.metrics.errorsLast24h} · Feedback: {data.metrics.openFeedbackCount}
              </p>
            </div>
          </div>

          {/* Runtime Health & Quick Actions */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <Cpu className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>API Runtime & DB Diagnostics</span>
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    data.system.dbHealthy
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                  }`}
                >
                  {data.system.dbHealthy ? 'DB Healthy' : 'DB Degraded'}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <dt className="text-[#64748B] dark:text-[#9CA3AF]">Memory RSS / Heap</dt>
                  <dd className="mt-1 font-bold tabular-nums">
                    {data.system.rssMb} MB / {data.system.heapUsedMb} MB
                  </dd>
                </div>
                <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 dark:border-[#2A2F38] dark:bg-[#13161B]">
                  <dt className="text-[#64748B] dark:text-[#9CA3AF]">Uptime / Node</dt>
                  <dd className="mt-1 font-bold tabular-nums">
                    {Math.floor(data.system.uptimeSeconds / 60)}m · {data.system.nodeVersion}
                  </dd>
                </div>
              </dl>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  to={ROUTES.ADMIN.BUSINESSES}
                  className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-1.5 text-xs font-semibold text-[#15548A] hover:border-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB]"
                >
                  Manage Businesses →
                </Link>
                <Link
                  to={ROUTES.ADMIN.SUPPORT}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3 py-1.5 text-xs font-semibold text-[#15548A] hover:border-[#15548A] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#E5E7EB]"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Open Feedback ({data.metrics.openFeedbackCount})</span>
                </Link>
              </div>
            </section>

            <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">Latest Scheduler Runs</h2>
                <Link
                  to={ROUTES.ADMIN.REPORTS_MONITOR}
                  className="text-xs font-semibold text-[#15548A] hover:underline dark:text-[#F4C452]"
                >
                  View all →
                </Link>
              </div>
              {data.recentSchedulerRuns.length === 0 ? (
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                  No scheduler telemetry recorded yet. Runs appear automatically after scheduled IST reports or manual catch-ups.
                </p>
              ) : (
                <ul className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] text-xs">
                  {data.recentSchedulerRuns.slice(0, 5).map((run) => (
                    <li key={run.id} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <span className="font-bold">{run.frequency}</span>
                        <span className="ml-2 text-[#64748B] dark:text-[#9CA3AF]">{run.trigger_type}</span>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          run.status === 'SUCCESS'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                        }`}
                      >
                        {run.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
};
