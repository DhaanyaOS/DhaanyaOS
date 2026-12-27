import React, { useCallback, useEffect, useState } from 'react';
import { Lock, RefreshCw, AlertTriangle, Megaphone } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  createAdminAnnouncement,
  createAdminIncident,
  getAdminAnnouncements,
  getAdminAuditLogs,
  getAdminIncidents,
  toggleAdminAnnouncement,
  updateAdminIncident,
} from '../../lib/adminApi';

export const AdminSecurityPage: React.FC = () => {
  const [tab, setTab] = useState<'audit' | 'incidents' | 'announcements'>('audit');
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<Array<Record<string, unknown>>>([]);
  const [retentionDays, setRetentionDays] = useState(365);
  const [incidents, setIncidents] = useState<Array<Record<string, unknown>>>([]);
  const [announcements, setAnnouncements] = useState<Array<Record<string, unknown>>>([]);

  const [incSeverity, setIncSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('HIGH');
  const [incTitle, setIncTitle] = useState('');
  const [incSummary, setIncSummary] = useState('');
  const [incNotifyOwners, setIncNotifyOwners] = useState(true);

  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');
  const [annTone, setAnnTone] = useState<'INFO' | 'WARNING' | 'CRITICAL'>('INFO');

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [auditRes, incRes, annRes] = await Promise.all([
        getAdminAuditLogs({ limit: 100 }),
        getAdminIncidents(),
        getAdminAnnouncements(),
      ]);
      setLogs(auditRes.logs);
      setRetentionDays(auditRes.retentionMinimumDays);
      setIncidents(incRes.incidents);
      setAnnouncements(annRes.announcements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLogIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createAdminIncident({
        severity: incSeverity,
        title: incTitle.trim(),
        summary: incSummary.trim(),
        affectedScope: 'ALL_BUSINESSES',
        affectedBusinessIds: [],
        notifyOwners: incNotifyOwners,
      });
      setSuccessMsg('Logged security incident with DPDP 72-hour notification deadline.');
      setIncTitle('');
      setIncSummary('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log security incident.');
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createAdminAnnouncement({
        titleEn: annTitleEn.trim(),
        bodyEn: annBodyEn.trim(),
        tone: annTone,
        targetRoles: ['OWNER', 'EMPLOYEE'],
        isActive: true,
      });
      setSuccessMsg('Published platform announcement.');
      setAnnTitleEn('');
      setAnnBodyEn('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create announcement.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Lock className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Security, 72h Breach Workflow & Audit Logs"
        subtitle={`DPDP Rule 6 immutable audit trail (minimum ${retentionDays}-day DB retention lock) & Rule 7 72-hour incident escalation.`}
        actions={
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['audit', `Immutable Audit Trail (${logs.length})`],
            ['incidents', `72h Breach & Incidents (${incidents.length})`],
            ['announcements', `Announcements (${announcements.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              tab === id
                ? 'bg-[#15548A] text-white dark:bg-[#2C313A] dark:text-[#F4C452]'
                : 'border border-[#D7DEE7] bg-white text-[#475569] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#D1D5DB]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Security Record Updated"
        message={successMsg}
        onClose={() => setSuccessMsg(null)}
      />

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div key={tab} className="dhaanya-page-enter space-y-4">
          {tab === 'audit' && (
            <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
              {logs.length === 0 ? (
                <p className="p-5 text-xs text-[#64748B]">No admin audit entries recorded yet.</p>
              ) : (
                logs.map((log) => (
                  <div key={String(log.id)} className="p-4 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        {String(log.action)} · <span className="text-[#15548A] dark:text-[#F4C452]">{String(log.actor_role)}</span>
                      </span>
                      <span className="text-[#64748B]">{new Date(String(log.created_at)).toLocaleString()}</span>
                    </div>
                    <p className="text-[#64748B] dark:text-[#9CA3AF]">
                      Target: {String(log.target_type)} {log.target_id ? `(${String(log.target_id)})` : ''}{' '}
                      {log.reason ? `· Reason: ${String(log.reason)}` : ''}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'incidents' && (
            <>
              <form
                onSubmit={handleLogIncident}
                className="rounded-2xl border border-red-200 bg-white p-5 space-y-3 text-xs dark:border-red-900/50 dark:bg-[#181B20]"
              >
                <h2 className="flex items-center gap-2 text-sm font-bold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Log Security Incident / Dispatch 72h Breach Notice</span>
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FloatingSelect
                    ariaLabel="Incident severity"
                    value={incSeverity}
                    onChange={(v) => setIncSeverity(v as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')}
                    options={[
                      { value: 'LOW', label: 'LOW' },
                      { value: 'MEDIUM', label: 'MEDIUM' },
                      { value: 'HIGH', label: 'HIGH' },
                      { value: 'CRITICAL', label: 'CRITICAL' },
                    ]}
                    triggerClassName="h-9 rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    value={incTitle}
                    onChange={(e) => setIncTitle(e.target.value)}
                    placeholder="Incident headline"
                    className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                  />
                </div>
                <textarea
                  rows={3}
                  required
                  value={incSummary}
                  onChange={(e) => setIncSummary(e.target.value)}
                  placeholder="Summary of impact & remediation instructions for Business Owners..."
                  className="w-full rounded-lg border border-[#D7DEE7] bg-white p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={incNotifyOwners}
                    onChange={(e) => setIncNotifyOwners(e.target.checked)}
                  />
                  <span>Broadcast alert notice immediately to affected Business Owners</span>
                </label>
                <button
                  type="submit"
                  className="inline-flex h-9 items-center rounded-xl bg-red-600 px-4 font-bold text-white hover:bg-red-700"
                >
                  Log Incident (Starts 72h DPB Clock)
                </button>
              </form>

              <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
                {incidents.map((inc) => (
                  <div key={String(inc.id)} className="p-4 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">
                        [{String(inc.severity)}] {String(inc.title)}
                      </span>
                      <FloatingSelect
                        ariaLabel="Incident status"
                        value={String(inc.status)}
                        onChange={(val) =>
                          void updateAdminIncident(String(inc.id), {
                            status: val as 'INVESTIGATING' | 'NOTIFIED' | 'CONTAINED' | 'CLOSED',
                          }).then(loadAll)
                        }
                        options={[
                          { value: 'INVESTIGATING', label: 'INVESTIGATING' },
                          { value: 'NOTIFIED', label: 'NOTIFIED' },
                          { value: 'CONTAINED', label: 'CONTAINED' },
                          { value: 'CLOSED', label: 'CLOSED' },
                        ]}
                        className="w-40"
                        triggerClassName="h-8 rounded-lg text-[11px]"
                      />
                    </div>
                    <p>{String(inc.summary)}</p>
                    <p className="text-[11px] text-[#64748B]">
                      72h DPB Deadline: {new Date(String(inc.dpb_notification_due_at)).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'announcements' && (
            <>
              <form
                onSubmit={handleCreateAnnouncement}
                className="rounded-2xl border border-[#D7DEE7] bg-white p-5 space-y-3 text-xs dark:border-[#323843] dark:bg-[#181B20]"
              >
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <Megaphone className="h-4 w-4 text-[#15548A] dark:text-[#F4C452]" />
                  <span>Publish Workspace Announcement</span>
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={annTitleEn}
                    onChange={(e) => setAnnTitleEn(e.target.value)}
                    placeholder="Announcement title"
                    className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                  />
                  <FloatingSelect
                    ariaLabel="Tone"
                    value={annTone}
                    onChange={(v) => setAnnTone(v as 'INFO' | 'WARNING' | 'CRITICAL')}
                    options={[
                      { value: 'INFO', label: 'INFO' },
                      { value: 'WARNING', label: 'WARNING' },
                      { value: 'CRITICAL', label: 'CRITICAL' },
                    ]}
                    triggerClassName="h-9 rounded-lg"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={annBodyEn}
                  onChange={(e) => setAnnBodyEn(e.target.value)}
                  placeholder="Announcement message shown across Owner/Employee workspaces..."
                  className="w-full rounded-lg border border-[#D7DEE7] bg-white p-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <button
                  type="submit"
                  className="inline-flex h-9 items-center rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
                >
                  Publish Banner
                </button>
              </form>

              <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
                {announcements.map((ann) => {
                  const id = String(ann.id);
                  const active = Boolean(ann.is_active);
                  const titleObj = (ann.title_i18n || {}) as Record<string, string>;
                  return (
                    <div key={id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
                      <div>
                        <p className="font-bold">[{String(ann.tone)}] {titleObj.en || 'Announcement'}</p>
                        <p className="text-[#64748B]">{active ? 'Active banner' : 'Inactive'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleAdminAnnouncement(id, !active).then(loadAll)}
                        className="rounded-lg border border-[#D7DEE7] px-3 py-1.5 font-bold dark:border-[#2A2F38]"
                      >
                        {active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
