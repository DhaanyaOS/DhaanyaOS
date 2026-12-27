import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  Lock,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  AdminAuditLogEntry,
  createAdminAnnouncement,
  createAdminIncident,
  getAdminAnnouncements,
  getAdminAuditLogs,
  getAdminIncidents,
  toggleAdminAnnouncement,
  updateAdminIncident,
} from '../../lib/adminApi';

const AUDIT_PAGE_SIZE = 10;

const TARGET_TYPE_OPTIONS = [
  { value: '', label: 'All targets' },
  { value: 'BUSINESS', label: 'Business' },
  { value: 'PLATFORM_ADMIN', label: 'Platform Admin' },
  { value: 'SETTING', label: 'Config / Setting' },
  { value: 'BILLING', label: 'Billing & GST' },
  { value: 'ONBOARDING_CODE', label: 'Onboarding Code' },
  { value: 'INVITATION', label: 'Invitation' },
  { value: 'FEEDBACK', label: 'Client Feedback' },
  { value: 'INCIDENT', label: 'Security Incident' },
  { value: 'ANNOUNCEMENT', label: 'Announcement' },
  { value: 'USER', label: 'Auth User' },
];

const ACTION_FILTER_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'SUPPORT_VIEW_STARTED', label: 'Support View Started' },
  { value: 'SUPPORT_VIEW_ENDED', label: 'Support View Ended' },
  { value: 'SUPPORT_VIEW_REVOKED', label: 'Support View Revoked' },
  { value: 'SUPPORT_VIEW_READ', label: 'Support View Read (Legacy)' },
  { value: 'BUSINESS_STATUS_CHANGE', label: 'Business Status Change' },
  { value: 'BUSINESS_NOTES_UPDATE', label: 'Business Notes Update' },
  { value: 'BUSINESS_FLAGS_UPDATE', label: 'Business Feature Flags' },
  { value: 'BUSINESS_QUOTAS_UPDATE', label: 'Business Quotas Update' },
  { value: 'BUSINESS_OWNER_TRANSFER', label: 'Ownership Transfer' },
  { value: 'WORKSPACE_OFFBOARDING_EXPORT', label: 'Offboarding Export' },
  { value: 'WORKSPACE_PERMANENT_PURGE', label: 'Workspace Permanent Purge' },
  { value: 'PLATFORM_ADMIN_ADD', label: 'Admin Added' },
  { value: 'PLATFORM_ADMIN_UPDATE', label: 'Admin Updated' },
  { value: 'PLATFORM_SETTING_UPDATE', label: 'Setting Updated' },
  { value: 'ONBOARDING_CODE_CREATE', label: 'Onboarding Code Created' },
  { value: 'ONBOARDING_CODE_TOGGLE', label: 'Onboarding Code Toggled' },
  { value: 'INVITATION_TROUBLESHOOT_REVOKE', label: 'Invitation Revoked' },
  { value: 'BUSINESS_SUBSCRIPTION_UPDATE', label: 'Subscription Updated' },
  { value: 'GST_INVOICE_RECORD', label: 'GST Invoice Recorded' },
  { value: 'STOCK_REPORT_MANUAL_RERUN', label: 'Report Manual Re-run' },
  { value: 'FEEDBACK_STATUS_UPDATE', label: 'Feedback Status Update' },
  { value: 'SECURITY_INCIDENT_LOGGED', label: 'Incident Logged' },
  { value: 'BREACH_NOTICE_DISPATCHED', label: 'Breach Notice Dispatched' },
  { value: 'SECURITY_INCIDENT_UPDATE', label: 'Incident Updated' },
  { value: 'PLATFORM_ANNOUNCEMENT_CREATE', label: 'Announcement Created' },
  { value: 'EMERGENCY_SESSION_REVOKE', label: 'Session Revoked' },
];

function formatActionTitle(action: string): string {
  return action
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function summarizeUserAgent(ua: string | null): string {
  if (!ua) return 'Unknown client';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
      ? 'Chrome'
      : /Firefox\//i.test(ua)
        ? 'Firefox'
        : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
          ? 'Safari'
          : /node|undici|curl/i.test(ua)
            ? 'API / CLI Client'
            : 'Browser / Client';
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua)
      ? 'macOS'
      : /Android/i.test(ua)
        ? 'Android'
        : /iPhone|iPad/i.test(ua)
          ? 'iOS'
          : /Linux/i.test(ua)
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

function resolveTargetSummary(log: AdminAuditLogEntry): {
  primary: string;
  secondary: string | null;
} {
  if (log.target_business_name) {
    const meta = [log.target_business_status, log.target_business_type].filter(Boolean).join(' · ');
    return {
      primary: log.target_business_name,
      secondary: meta || (log.target_id ? `ID: ${log.target_id}` : null),
    };
  }
  if (log.target_admin_name || log.target_admin_email) {
    return {
      primary: log.target_admin_name || log.target_admin_email || 'Platform Admin',
      secondary: [log.target_admin_email, log.target_admin_role].filter(Boolean).join(' · ') || null,
    };
  }
  if (log.target_id) {
    return {
      primary: `${formatActionTitle(log.target_type)}: ${log.target_id}`,
      secondary: null,
    };
  }
  return {
    primary: formatActionTitle(log.target_type),
    secondary: null,
  };
}

function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function buildPageNumbers(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);
  return pages;
}

export const AdminSecurityPage: React.FC = () => {
  const [tab, setTab] = useState<'audit' | 'incidents' | 'announcements'>('audit');
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [logs, setLogs] = useState<AdminAuditLogEntry[]>([]);
  const [auditTotalCount, setAuditTotalCount] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditTargetFilter, setAuditTargetFilter] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null);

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

  const loadAuditLogs = useCallback(
    async (pageNumber: number, actionFilter: string, targetTypeFilter: string) => {
      setAuditLoading(true);
      setError(null);
      try {
        const offset = (pageNumber - 1) * AUDIT_PAGE_SIZE;
        const auditRes = await getAdminAuditLogs({
          limit: AUDIT_PAGE_SIZE,
          offset,
          action: actionFilter || undefined,
          targetType: targetTypeFilter || undefined,
        });
        setLogs(auditRes.logs);
        setAuditTotalCount(auditRes.totalCount);
        setRetentionDays(auditRes.retentionMinimumDays);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load audit logs.');
      } finally {
        setAuditLoading(false);
      }
    },
    []
  );

  const loadSecondarySections = useCallback(async () => {
    const [incRes, annRes] = await Promise.all([getAdminIncidents(), getAdminAnnouncements()]);
    setIncidents(incRes.incidents);
    setAnnouncements(annRes.announcements);
  }, []);

  const loadAll = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setInitialLoading(true);
      setError(null);
      try {
        await Promise.all([
          loadAuditLogs(auditPage, auditActionFilter, auditTargetFilter),
          loadSecondarySections(),
        ]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load security data.');
      } finally {
        setInitialLoading(false);
        setRefreshing(false);
      }
    },
    [auditActionFilter, auditPage, auditTargetFilter, loadAuditLogs, loadSecondarySections]
  );

  useEffect(() => {
    void loadSecondarySections().catch((err) => {
      setError(err instanceof Error ? err.message : 'Failed to load security records.');
    });
  }, [loadSecondarySections]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      await loadAuditLogs(auditPage, auditActionFilter, auditTargetFilter);
      if (active) setInitialLoading(false);
    };
    void run();
    return () => {
      active = false;
    };
  }, [auditActionFilter, auditPage, auditTargetFilter, loadAuditLogs]);

  const handlePageChange = (nextPage: number) => {
    setSelectedAuditId(null);
    setAuditPage(nextPage);
  };

  const handleFilterChange = (nextAction: string, nextTargetType: string) => {
    setSelectedAuditId(null);
    setAuditPage(1);
    setAuditActionFilter(nextAction);
    setAuditTargetFilter(nextTargetType);
  };

  const selectedAuditLog = useMemo(
    () => logs.find((entry) => entry.id === selectedAuditId) ?? null,
    [logs, selectedAuditId]
  );

  const totalPages = Math.max(1, Math.ceil(auditTotalCount / AUDIT_PAGE_SIZE));
  const startItem = auditTotalCount === 0 ? 0 : (auditPage - 1) * AUDIT_PAGE_SIZE + 1;
  const endItem = Math.min((auditPage - 1) * AUDIT_PAGE_SIZE + logs.length, auditTotalCount);
  const pageNumbers = useMemo(() => buildPageNumbers(auditPage, totalPages), [auditPage, totalPages]);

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
      await loadAll(true);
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
      await loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create announcement.');
    }
  };

  const auditDetailContent = useMemo(() => {
    if (!selectedAuditLog) {
      return (
        <div className="p-6 text-xs text-[#64748B] dark:text-[#9CA3AF]">
          Select any audit event to inspect the operator identity, resolved target entity, reason,
          before/after change diff, and client request forensics.
        </div>
      );
    }

    const target = resolveTargetSummary(selectedAuditLog);
    const createdDate = new Date(selectedAuditLog.created_at);
    const diff = selectedAuditLog.diff_json;
    const diffObject =
      diff && typeof diff === 'object' && !Array.isArray(diff)
        ? Object.entries(diff as Record<string, unknown>)
        : null;

    return (
      <div className="p-4 sm:p-5 space-y-4 text-xs">
        <div className="space-y-2 border-b border-[#E5E9EF] pb-3.5 dark:border-[#2A2F38]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#15548A]/20 bg-[#15548A]/10 px-2.5 py-0.5 text-[11px] font-bold text-[#15548A] dark:border-[#F4C452]/25 dark:bg-[#F4C452]/10 dark:text-[#F4C452]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{selectedAuditLog.action}</span>
            </span>
            <span className="rounded-full border border-[#D7DEE7] px-2 py-0.5 text-[10px] font-bold text-[#475569] dark:border-[#323843] dark:text-[#D1D5DB]">
              DPDP {retentionDays}-Day Lock
            </span>
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
              {formatActionTitle(selectedAuditLog.action)}
            </h3>
            <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
              {createdDate.toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'medium',
              })}{' '}
              IST
            </p>
          </div>
          <p className="font-mono text-[10px] text-[#64748B] dark:text-[#9CA3AF] break-all">
            Audit ID: {selectedAuditLog.id}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 space-y-1 dark:border-[#2A2F38] dark:bg-[#13161B]">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
              <User className="h-3 w-3" />
              <span>Actor / Operator</span>
            </p>
            <p className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
              {selectedAuditLog.actor_name || 'Platform Operator'}{' '}
              <span className="font-semibold text-[#15548A] dark:text-[#F4C452]">
                ({selectedAuditLog.actor_role})
              </span>
            </p>
            {selectedAuditLog.actor_email && (
              <p className="text-[11px] text-[#475569] dark:text-[#D1D5DB] break-all">
                {selectedAuditLog.actor_email}
              </p>
            )}
            <p className="font-mono text-[10px] text-[#64748B] dark:text-[#9CA3AF] break-all">
              User ID: {selectedAuditLog.actor_user_id}
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 space-y-1 dark:border-[#2A2F38] dark:bg-[#13161B]">
            <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
              <Eye className="h-3 w-3" />
              <span>Target Entity ({selectedAuditLog.target_type})</span>
            </p>
            <p className="font-bold text-[#202B36] dark:text-[#ECEEF2] break-words">
              {target.primary}
            </p>
            {target.secondary && (
              <p className="text-[11px] text-[#475569] dark:text-[#D1D5DB] break-all">
                {target.secondary}
              </p>
            )}
            {selectedAuditLog.target_id && (
              <p className="font-mono text-[10px] text-[#64748B] dark:text-[#9CA3AF] break-all">
                Target ID: {selectedAuditLog.target_id}
              </p>
            )}
            {selectedAuditLog.target_business_id &&
              selectedAuditLog.target_business_id !== selectedAuditLog.target_id && (
                <p className="font-mono text-[10px] text-[#64748B] dark:text-[#9CA3AF] break-all">
                  Business ID: {selectedAuditLog.target_business_id}
                </p>
              )}
          </div>
        </div>

        <div className="rounded-xl border border-[#E5E9EF] bg-white p-3 space-y-1 dark:border-[#2A2F38] dark:bg-[#13161B]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
            Audit Reason / Context
          </p>
          <p className="text-xs text-[#202B36] dark:text-[#ECEEF2] break-words">
            {selectedAuditLog.reason || 'No manual reason recorded for this automated/system event.'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E9EF] bg-white p-3 space-y-2 dark:border-[#2A2F38] dark:bg-[#13161B]">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
            Change Diff & Payload Metadata
          </p>
          {diff === null || diff === undefined ? (
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
              No field changes or extra payload recorded for this read/inspection event.
            </p>
          ) : (
            <div className="space-y-2.5">
              {diffObject && diffObject.length > 0 && (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {diffObject.map(([key, val]) => (
                    <div
                      key={key}
                      className="rounded-lg border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 py-1.5 dark:border-[#2A2F38] dark:bg-[#181B20]"
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#9CA3AF]">
                        {key}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] font-semibold text-[#202B36] dark:text-[#ECEEF2] break-all">
                        {formatDiffValue(val)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
              <pre className="max-h-48 overflow-auto rounded-lg border border-[#E5E9EF] bg-[#F7F8F7] p-2.5 font-mono text-[11px] text-[#334155] whitespace-pre-wrap break-words dark:border-[#2A2F38] dark:bg-[#181B20] dark:text-[#D1D5DB]">
                {JSON.stringify(diff, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3 space-y-1.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
            <Globe className="h-3 w-3" />
            <span>Client Request Forensics</span>
          </p>
          <div className="grid grid-cols-1 gap-1 text-[11px]">
            <p className="break-all">
              <span className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">IP Address:</span>{' '}
              <span className="font-mono text-[#202B36] dark:text-[#ECEEF2]">
                {selectedAuditLog.ip_address || 'Not captured'}
              </span>
            </p>
            <p>
              <span className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">Client:</span>{' '}
              <span className="font-semibold text-[#202B36] dark:text-[#ECEEF2]">
                {summarizeUserAgent(selectedAuditLog.user_agent)}
              </span>
            </p>
            {selectedAuditLog.user_agent && (
              <p className="font-mono text-[10px] text-[#64748B] dark:text-[#9CA3AF] break-all">
                {selectedAuditLog.user_agent}
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }, [retentionDays, selectedAuditLog]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Lock className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Security, 72h Breach Workflow & Audit Logs"
        subtitle={`DPDP Rule 6 immutable audit trail (minimum ${retentionDays}-day DB retention lock) & Rule 7 72-hour incident escalation.`}
        actions={
          <button
            type="button"
            disabled={refreshing || auditLoading}
            onClick={() => void loadAll(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold disabled:opacity-60 dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing || auditLoading ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        }
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['audit', `Immutable Audit Trail (${auditTotalCount})`],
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

      {initialLoading ? (
        <AdminSectionSkeleton />
      ) : (
        <div key={tab} className="dhaanya-page-enter space-y-4">
          {tab === 'audit' && (
            <div className="space-y-4">
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#D7DEE7] bg-white p-3.5 text-xs dark:border-[#323843] dark:bg-[#181B20]">
                <FloatingSelect
                  ariaLabel="Filter by target type"
                  value={auditTargetFilter}
                  onChange={(val) => handleFilterChange(auditActionFilter, val)}
                  options={TARGET_TYPE_OPTIONS}
                  className="w-full sm:w-44"
                  triggerClassName="h-9 rounded-xl text-xs"
                />
                <FloatingSelect
                  ariaLabel="Filter by action"
                  value={auditActionFilter}
                  onChange={(val) => handleFilterChange(val, auditTargetFilter)}
                  options={ACTION_FILTER_OPTIONS}
                  className="w-full sm:w-56"
                  triggerClassName="h-9 rounded-xl text-xs"
                />
                {(auditActionFilter || auditTargetFilter) && (
                  <button
                    type="button"
                    onClick={() => handleFilterChange('', '')}
                    className="rounded-xl border border-[#D7DEE7] px-3 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F7F8F7] dark:border-[#323843] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]"
                  >
                    Reset filters
                  </button>
                )}
                <span className="ml-auto text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                  Click any log entry to view full payload & forensics
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                {/* Left: Paginated List of 10 Audit Logs */}
                <section className="min-w-0 flex flex-col overflow-hidden rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
                  <div className="flex items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                      Audit Events
                    </h2>
                    <span className="text-xs font-semibold tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                      {auditTotalCount} total
                    </span>
                  </div>

                  {auditLoading && logs.length > 0 && (
                    <div className="h-0.5 w-full dhaanya-shimmer" aria-hidden="true" />
                  )}

                  {auditLoading && logs.length === 0 ? (
                    <div className="p-5 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                      Loading audit logs...
                    </div>
                  ) : logs.length === 0 ? (
                    <p className="p-6 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                      No admin audit entries match the current filters.
                    </p>
                  ) : (
                    <ul
                      key={`${auditPage}:${auditActionFilter}:${auditTargetFilter}`}
                      className={`dhaanya-page-enter divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] transition-opacity duration-150 ${
                        auditLoading ? 'opacity-60' : 'opacity-100'
                      }`}
                    >
                      {logs.map((log) => {
                        const target = resolveTargetSummary(log);
                        const isSelected = selectedAuditId === log.id;
                        const hasDiff = log.diff_json !== null && log.diff_json !== undefined;

                        return (
                          <li key={log.id}>
                            <button
                              type="button"
                              onClick={() => setSelectedAuditId(log.id)}
                              aria-current={isSelected ? 'true' : undefined}
                              className={`w-full px-4 py-3.5 text-left text-xs transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] ${
                                isSelected ? 'bg-sky-50 dark:bg-[#232730]' : ''
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                                    {log.action}
                                  </span>
                                  <span className="text-[#64748B]">·</span>
                                  <span className="font-bold text-[#15548A] dark:text-[#F4C452]">
                                    {log.actor_role}
                                  </span>
                                  {hasDiff && (
                                    <span className="rounded border border-[#D7DEE7] bg-[#F7F8F7] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569] dark:border-[#323843] dark:bg-[#13161B] dark:text-[#D1D5DB]">
                                      Diff
                                    </span>
                                  )}
                                </div>
                                <time className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                                  {new Date(log.created_at).toLocaleString('en-IN', {
                                    timeZone: 'Asia/Kolkata',
                                    dateStyle: 'short',
                                    timeStyle: 'medium',
                                  })}
                                </time>
                              </div>

                              <div className="mt-1.5 grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-2">
                                <p className="truncate text-[#334155] dark:text-[#D1D5DB]">
                                  <span className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                    Actor:
                                  </span>{' '}
                                  {log.actor_name || log.actor_email || log.actor_user_id.slice(0, 8)}
                                  {log.actor_email && log.actor_name ? ` (${log.actor_email})` : ''}
                                </p>
                                <p className="truncate text-[#334155] dark:text-[#D1D5DB]">
                                  <span className="font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                                    Target:
                                  </span>{' '}
                                  {target.primary}
                                </p>
                              </div>

                              {(log.reason || log.ip_address) && (
                                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                                  <span className="truncate">
                                    {log.reason ? `Reason: ${log.reason}` : ''}
                                  </span>
                                  {log.ip_address && (
                                    <span className="font-mono text-[10px] shrink-0">
                                      IP: {log.ip_address}
                                    </span>
                                  )}
                                </div>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Pagination Footer (10 items per page) */}
                  {auditTotalCount > 0 && (
                    <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E9EF] px-4 py-3 text-xs dark:border-[#2A2F38]">
                      <span className="text-[11px] font-medium tabular-nums text-[#64748B] dark:text-[#9CA3AF]">
                        Showing {startItem}–{endItem} of {auditTotalCount} · Page {auditPage} of{' '}
                        {totalPages}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handlePageChange(auditPage - 1)}
                          disabled={auditLoading || auditPage <= 1}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          <span>Previous</span>
                        </button>

                        {pageNumbers.map((item, idx) =>
                          item === 'ellipsis' ? (
                            <span
                              key={`ellipsis-${idx}`}
                              className="px-1.5 text-xs text-[#64748B] dark:text-[#9CA3AF]"
                            >
                              …
                            </span>
                          ) : (
                            <button
                              key={item}
                              type="button"
                              disabled={auditLoading}
                              onClick={() => handlePageChange(item)}
                              aria-current={auditPage === item ? 'page' : undefined}
                              className={`min-w-[1.85rem] rounded-lg px-2 py-1 text-xs font-bold tabular-nums transition-colors ${
                                auditPage === item
                                  ? 'bg-[#15548A] text-white dark:bg-[#2C313A] dark:text-[#F4C452]'
                                  : 'text-[#475569] hover:bg-[#F7F8F7] dark:text-[#D1D5DB] dark:hover:bg-[#1E2229]'
                              }`}
                            >
                              {item}
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() => handlePageChange(auditPage + 1)}
                          disabled={auditLoading || auditPage >= totalPages}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#15548A] hover:bg-[#F7F8F7] disabled:opacity-40 dark:text-[#E5E7EB] dark:hover:bg-[#1E2229]"
                        >
                          <span>Next</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </footer>
                  )}
                </section>

                {/* Right: Desktop Audit Event Details Inspector */}
                <section className="hidden lg:flex lg:flex-col lg:max-h-[calc(100dvh-16rem)] min-w-0 overflow-hidden rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
                  <div className="shrink-0 border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                      Audit Event Details
                    </h2>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain dashboard-scrollbar">
                    {auditDetailContent}
                  </div>
                </section>
              </div>

              {/* Medium & Small Screens (< lg) Floating Audit Detail Modal */}
              <FloatingDetailModal
                isOpen={Boolean(selectedAuditLog)}
                title="Audit Event Details"
                onClose={() => setSelectedAuditId(null)}
              >
                {auditDetailContent}
              </FloatingDetailModal>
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
                          }).then(() => loadAll(true))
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
                        onClick={() => void toggleAdminAnnouncement(id, !active).then(() => loadAll(true))}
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
