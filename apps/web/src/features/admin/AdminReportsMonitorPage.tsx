import React, { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Play } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  AdminBusinessListItem,
  getAdminBusinesses,
  getAdminSchedulerRuns,
  triggerAdminReportRerun,
} from '../../lib/adminApi';

export const AdminReportsMonitorPage: React.FC = () => {
  const [runs, setRuns] = useState<Array<Record<string, unknown>>>([]);
  const [businesses, setBusinesses] = useState<AdminBusinessListItem[]>([]);
  const [freqFilter, setFreqFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [rerunBizId, setRerunBizId] = useState('');
  const [rerunFreq, setRerunFreq] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY'>('DAILY');
  const [runningManual, setRunningManual] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [runsRes, bizRes] = await Promise.all([
        getAdminSchedulerRuns({
          frequency: freqFilter || undefined,
          status: statusFilter || undefined,
        }),
        getAdminBusinesses(),
      ]);
      setRuns(runsRes.runs);
      setBusinesses(bizRes.businesses);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load scheduler telemetry.');
    } finally {
      setLoading(false);
    }
  }, [freqFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleManualRerun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rerunBizId) return;
    setRunningManual(true);
    setError(null);
    try {
      const res = await triggerAdminReportRerun({ businessId: rerunBizId, frequency: rerunFreq });
      setSuccessMsg(
        `Verified ${res.verifiedReportCount} report(s) for ${res.businessName} in ${res.durationMs}ms.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manual rerun failed.');
    } finally {
      setRunningManual(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Activity className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Stock Reports Scheduler Monitor"
        subtitle="Track IST Daily, Weekly, Monthly, and Yearly cron outcomes and trigger manual catch-up runs."
        actions={
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Scheduler Catch-Up Completed"
        message={successMsg}
        onClose={() => setSuccessMsg(null)}
      />

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      {/* Manual Catch-Up Trigger */}
      <form
        onSubmit={handleManualRerun}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-[#D7DEE7] bg-white p-4 sm:grid-cols-3 dark:border-[#323843] dark:bg-[#181B20]"
      >
        <FloatingSelect
          ariaLabel="Select business for rerun"
          value={rerunBizId}
          onChange={setRerunBizId}
          placeholder="Select business..."
          options={businesses.map((b) => ({ value: b.id, label: b.name }))}
          triggerClassName="h-10 rounded-xl"
        />
        <FloatingSelect
          ariaLabel="Select frequency"
          value={rerunFreq}
          onChange={(v) => setRerunFreq(v as 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY')}
          options={[
            { value: 'DAILY', label: 'Daily (12:00 AM IST)' },
            { value: 'WEEKLY', label: 'Weekly (Sun 12:30 AM IST)' },
            { value: 'MONTHLY', label: 'Monthly (1st 1:00 AM IST)' },
            { value: 'YEARLY', label: 'Yearly (Jan 1 2:00 AM IST)' },
          ]}
          triggerClassName="h-10 rounded-xl"
        />
        <button
          type="submit"
          disabled={!rerunBizId || runningManual}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white disabled:opacity-50 dark:bg-[#2C313A]"
        >
          <Play className="h-3.5 w-3.5" />
          <span>{runningManual ? 'Running Catch-Up...' : 'Trigger Manual Catch-Up'}</span>
        </button>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <FloatingSelect
          ariaLabel="Filter frequency"
          value={freqFilter}
          onChange={setFreqFilter}
          options={[
            { value: '', label: 'All Frequencies' },
            { value: 'DAILY', label: 'DAILY' },
            { value: 'WEEKLY', label: 'WEEKLY' },
            { value: 'MONTHLY', label: 'MONTHLY' },
            { value: 'YEARLY', label: 'YEARLY' },
          ]}
          className="w-44"
          triggerClassName="h-10 rounded-xl"
        />
        <FloatingSelect
          ariaLabel="Filter run status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: 'All Statuses' },
            { value: 'SUCCESS', label: 'SUCCESS' },
            { value: 'FAILED', label: 'FAILED' },
          ]}
          className="w-40"
          triggerClassName="h-10 rounded-xl"
        />
      </div>

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38] dhaanya-page-enter">
          {runs.length === 0 ? (
            <p className="p-6 text-xs text-[#64748B]">No scheduler run history matches your filters.</p>
          ) : (
            runs.map((run) => (
              <div key={String(run.id)} className="p-4 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold">
                    {String(run.frequency)} · {String(run.trigger_type)}
                    {run.businessName ? ` — ${String(run.businessName)}` : ''}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                      run.status === 'SUCCESS'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                    }`}
                  >
                    {String(run.status)}
                  </span>
                </div>
                <p className="text-[#64748B] dark:text-[#9CA3AF]">
                  {new Date(String(run.created_at)).toLocaleString()} · {String(run.duration_ms ?? 0)}ms
                </p>
                {Boolean(run.error_summary) && (
                  <p className="mt-1 rounded-lg bg-red-50 p-2 font-mono text-[11px] text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    {String(run.error_summary)}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
