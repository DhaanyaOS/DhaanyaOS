import React, { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  getAdminErrorLogs,
  getAdminFeedback,
  updateAdminFeedbackStatus,
} from '../../lib/adminApi';

export const AdminSupportPage: React.FC = () => {
  const [tab, setTab] = useState<'feedback' | 'errors'>('feedback');
  const [feedback, setFeedback] = useState<Array<Record<string, unknown>>>([]);
  const [errors, setErrors] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fbRes, errRes] = await Promise.all([getAdminFeedback(), getAdminErrorLogs()]);
      setFeedback(fbRes.feedback);
      setErrors(errRes.errors);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load support queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<LifeBuoy className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Client Support & Diagnostics"
        subtitle="Review client feedback reports and PII-scrubbed API / web runtime errors."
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

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('feedback')}
          className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'feedback'
              ? 'bg-[#15548A] text-white dark:bg-[#2C313A] dark:text-[#F4C452]'
              : 'border border-[#D7DEE7] bg-white text-[#475569] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#D1D5DB]'
          }`}
        >
          Feedback Inbox ({feedback.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('errors')}
          className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
            tab === 'errors'
              ? 'bg-[#15548A] text-white dark:bg-[#2C313A] dark:text-[#F4C452]'
              : 'border border-[#D7DEE7] bg-white text-[#475569] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#D1D5DB]'
          }`}
        >
          Scrubbed Error Feed ({errors.length})
        </button>
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div key={tab} className="dhaanya-page-enter rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
          {tab === 'feedback' ? (
            feedback.length === 0 ? (
              <p className="p-6 text-xs text-[#64748B]">No client feedback submissions yet.</p>
            ) : (
              feedback.map((item) => {
                const id = String(item.id);
                const status = String(item.status) as 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
                return (
                  <div key={id} className="p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold">
                        [{String(item.category)}] {String(item.businessName || 'Unattached')} ·{' '}
                        <span className="font-normal text-[#64748B]">{String(item.route || '/')}</span>
                      </div>
                      <FloatingSelect
                        ariaLabel="Update feedback status"
                        value={status}
                        onChange={(nextStatus) =>
                          void updateAdminFeedbackStatus(id, {
                            status: nextStatus as 'OPEN' | 'IN_PROGRESS' | 'RESOLVED',
                          }).then(loadData)
                        }
                        options={[
                          { value: 'OPEN', label: 'OPEN' },
                          { value: 'IN_PROGRESS', label: 'IN_PROGRESS' },
                          { value: 'RESOLVED', label: 'RESOLVED' },
                        ]}
                        className="w-36"
                        triggerClassName="h-8 rounded-lg text-[11px]"
                      />
                    </div>
                    <p className="text-sm text-[#202B36] dark:text-[#ECEEF2]">{String(item.message)}</p>
                    <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                      v{String(item.app_version || '1.1.0')} · {String(item.language || 'en')} ·{' '}
                      {String(item.theme || 'light')} · {String(item.viewport || '-')} ·{' '}
                      {new Date(String(item.created_at)).toLocaleString()}
                    </p>
                  </div>
                );
              })
            )
          ) : errors.length === 0 ? (
            <p className="p-6 text-xs text-[#64748B]">No runtime errors logged.</p>
          ) : (
            errors.map((errItem) => (
              <div key={String(errItem.id)} className="p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {String(errItem.source)} · {String(errItem.error_code || 'ERROR')}
                  </span>
                  <span className="text-[#64748B]">{new Date(String(errItem.created_at)).toLocaleString()}</span>
                </div>
                {Boolean(errItem.route) && (
                  <p className="font-mono text-[11px] text-[#15548A] dark:text-[#F4C452]">
                    {String(errItem.route)}
                  </p>
                )}
                <pre className="whitespace-pre-wrap rounded-lg bg-[#F7F8F7] p-2.5 font-mono text-[11px] dark:bg-[#13161B]">
                  {String(errItem.sanitized_message)}
                </pre>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
