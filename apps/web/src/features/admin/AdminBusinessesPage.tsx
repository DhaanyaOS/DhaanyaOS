import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Search,
  RefreshCw,
  ShieldAlert,
  Download,
  Trash2,
  Eye,
  ExternalLink,
  UserCheck,
  Loader2,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { FloatingDetailModal } from '../../components/FloatingDetailModal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import { useCurrentAdminRole } from './useCurrentAdminRole';
import { ROUTES } from '../../lib/routes';
import { getPlatformNotice } from '../../lib/api';
import { consumeSupportTerminationNotice, setSupportSession } from '../../lib/supportMode';
import {
  AdminBusinessDetailResponse,
  AdminBusinessListItem,
  getAdminBusinessDetail,
  getAdminBusinesses,
  getAdminOffboardingExport,
  getAdminSupportInspect,
  purgeAdminBusinessWorkspace,
  startSupportViewSession,
  SupportInspectResponse,
  transferAdminBusinessOwner,
  updateAdminBusinessNotes,
  updateAdminBusinessStatus,
} from '../../lib/adminApi';

export const AdminBusinessesPage: React.FC = () => {
  const navigate = useNavigate();
  const { isSuperAdmin } = useCurrentAdminRole();
  const [businesses, setBusinesses] = useState<AdminBusinessListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sandboxOnly, setSandboxOnly] = useState(false);
  const [supportConsentGloballyEnabled, setSupportConsentGloballyEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [supportTerminationNotice, setSupportTerminationNotice] = useState<string | null>(() =>
    consumeSupportTerminationNotice()
  );
  const [launchingWorkspace, setLaunchingWorkspace] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminBusinessDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [inspectData, setInspectData] = useState<SupportInspectResponse | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);

  // Action states
  const [statusTarget, setStatusTarget] = useState<'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [statusReason, setStatusReason] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [sandboxDraft, setSandboxDraft] = useState(false);
  const [savingAction, setSavingAction] = useState(false);
  const [transferUserId, setTransferUserId] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [purgeConfirmName, setPurgeConfirmName] = useState('');
  const [purgeReason, setPurgeReason] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadList = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [res, notice] = await Promise.all([
        getAdminBusinesses({
          q: searchInput.trim() || undefined,
          status: statusFilter || undefined,
          sandbox: sandboxOnly || undefined,
        }),
        getPlatformNotice().catch(() => null),
      ]);
      setBusinesses(res.businesses);
      if (notice) {
        setSupportConsentGloballyEnabled(notice.globalFlags?.supportConsentToggle !== false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load client businesses.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sandboxOnly, searchInput, statusFilter]);

  useEffect(() => {
    void loadList(false);
  }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    setInspectData(null);
    setInspectError(null);
    try {
      const res = await getAdminBusinessDetail(id);
      setDetail(res);
      setStatusTarget(res.business.account_status);
      setStatusReason(res.business.status_reason || '');
      setNotesDraft(res.business.internal_notes || '');
      setSandboxDraft(Boolean(res.business.is_sandbox));
      setTransferUserId('');
      setTransferReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load business details.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleSaveStatus = async () => {
    if (!selectedId || statusReason.trim().length < 3) {
      setError('Please provide a reason (at least 3 characters) for status changes.');
      return;
    }
    setSavingAction(true);
    setError(null);
    try {
      await updateAdminBusinessStatus(selectedId, {
        accountStatus: statusTarget,
        reason: statusReason.trim(),
      });
      setSuccessMsg(`Updated workspace status to ${statusTarget}.`);
      await Promise.all([loadList(true), loadDetail(selectedId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedId) return;
    setSavingAction(true);
    setError(null);
    try {
      await updateAdminBusinessNotes(selectedId, {
        internalNotes: notesDraft.trim() || null,
        isSandbox: sandboxDraft,
      });
      setSuccessMsg('Updated internal support notes and sandbox flag.');
      await Promise.all([loadList(true), loadDetail(selectedId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update notes.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSupportInspect = async () => {
    if (!selectedId) return;
    setInspectError(null);
    try {
      const res = await getAdminSupportInspect(selectedId);
      setInspectData(res);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Support inspection denied.');
    }
  };

  const handleLaunchReadOnlyWorkspace = useCallback(async () => {
    if (!selectedId || !detail?.activeSupportConsent) return;
    setLaunchingWorkspace(true);
    setInspectError(null);
    try {
      const session = await startSupportViewSession(selectedId);
      setSupportSession(session);
      navigate(ROUTES.OWNER.DASHBOARD);
    } catch (err) {
      setInspectError(
        err instanceof Error ? err.message : 'Could not launch Consented Read-Only Workspace.'
      );
    } finally {
      setLaunchingWorkspace(false);
    }
  }, [detail?.activeSupportConsent, navigate, selectedId]);

  const handleOffboardingExport = async () => {
    if (!selectedId || !detail) return;
    try {
      const archive = await getAdminOffboardingExport(selectedId);
      const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${detail.business.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-offboarding-archive.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSuccessMsg('Generated compliance offboarding export archive.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export archive.');
    }
  };

  const handleTransferOwner = async () => {
    if (!selectedId || !transferUserId || transferReason.trim().length < 5) {
      setError('Select a target member and enter a reason (min 5 chars).');
      return;
    }
    setSavingAction(true);
    try {
      await transferAdminBusinessOwner(selectedId, {
        newOwnerUserId: transferUserId,
        reason: transferReason.trim(),
      });
      setSuccessMsg('Transferred business ownership cleanly.');
      await loadDetail(selectedId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ownership transfer failed.');
    } finally {
      setSavingAction(false);
    }
  };

  const handlePurgeConfirm = async () => {
    if (!selectedId || !detail) return;
    setSavingAction(true);
    try {
      const res = await purgeAdminBusinessWorkspace(selectedId, {
        confirmBusinessName: purgeConfirmName,
        reason: purgeReason,
        deleteOrphanAuthUsers: true,
      });
      setPurgeDialogOpen(false);
      setSelectedId(null);
      setDetail(null);
      setPurgeConfirmName('');
      setPurgeReason('');
      setSuccessMsg(
        `Purged "${res.purgedBusinessName}" (${res.deletedAuthUsers} orphaned auth user(s) removed; statutory GST invoices preserved).`
      );
      await loadList(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workspace purge failed.');
    } finally {
      setSavingAction(false);
    }
  };

  const detailContent = useMemo(() => {
    if (detailLoading) {
      return (
        <div className="p-6 flex items-center gap-2 text-xs text-[#64748B]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading tenant summary...</span>
        </div>
      );
    }
    if (!detail) {
      return (
        <div className="p-6 text-xs text-[#64748B] dark:text-[#9CA3AF]">
          Select a business to view tenant metadata, lifecycle status, and consented support tools.
        </div>
      );
    }

    const nonOwnerMembers = detail.members.filter((m) => m.role.toUpperCase() !== 'OWNER');

    return (
      <div className="p-4 sm:p-5 space-y-5 text-xs">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
              {detail.business.name}
            </h3>
            <span className="rounded-full border border-[#D7DEE7] px-2.5 py-0.5 text-[10px] font-bold">
              {detail.business.account_status}
            </span>
          </div>
          <p className="text-[#64748B] dark:text-[#9CA3AF] font-mono text-[11px]">{detail.business.id}</p>
        </div>

        {/* Status Control */}
        <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3.5 space-y-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
          <p className="font-bold text-[#202B36] dark:text-[#ECEEF2]">Account Lifecycle Status</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <FloatingSelect
              ariaLabel="Account Status"
              value={statusTarget}
              onChange={(val) =>
                setStatusTarget(val as 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED')
              }
              options={[
                { value: 'ACTIVE', label: 'ACTIVE' },
                { value: 'TRIAL', label: 'TRIAL' },
                { value: 'PENDING', label: 'PENDING' },
                { value: 'SUSPENDED', label: 'SUSPENDED' },
              ]}
              triggerClassName="h-9 rounded-lg"
            />
            <input
              type="text"
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Audit reason (required)"
              className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#181B20]"
            />
          </div>
          <button
            type="button"
            disabled={savingAction}
            onClick={() => void handleSaveStatus()}
            className="inline-flex h-8 items-center rounded-lg bg-[#15548A] px-3 text-xs font-bold text-white disabled:opacity-50 dark:bg-[#2C313A]"
          >
            Update Status
          </button>
        </div>

        {/* Notes & Sandbox Flag */}
        <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] p-3.5 space-y-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]">
          <p className="font-bold text-[#202B36] dark:text-[#ECEEF2]">Support Notes & Sandbox Tag</p>
          <textarea
            rows={2}
            value={notesDraft}
            onChange={(e) => setNotesDraft(e.target.value)}
            placeholder="Internal support notes..."
            className="w-full rounded-lg border border-[#D7DEE7] bg-white p-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#181B20]"
          />
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={sandboxDraft}
              onChange={(e) => setSandboxDraft(e.target.checked)}
            />
            <span>Mark as QA / Sandbox Test Account</span>
          </label>
          <button
            type="button"
            disabled={savingAction}
            onClick={() => void handleSaveNotes()}
            className="inline-flex h-8 items-center rounded-lg border border-[#15548A] px-3 text-xs font-bold text-[#15548A] dark:border-[#4B5563] dark:text-[#E5E7EB]"
          >
            Save Notes
          </button>
        </div>

        {/* Consented Read-Only Support Inspection */}
        <div className="rounded-xl border border-[#E5E9EF] p-3.5 space-y-2.5 dark:border-[#2A2F38]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">Consented Read-Only Inspection</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  !supportConsentGloballyEnabled ||
                  !detail.activeSupportConsent ||
                  launchingWorkspace
                }
                onClick={() => void handleLaunchReadOnlyWorkspace()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-40 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/60"
              >
                {launchingWorkspace ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5" />
                )}
                <span>Launch Read-Only Workspace</span>
              </button>
              <button
                type="button"
                disabled={!supportConsentGloballyEnabled || !detail.activeSupportConsent}
                onClick={() => void handleSupportInspect()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#15548A] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40 dark:bg-[#2C313A]"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Open Diagnostic Snapshot</span>
              </button>
            </div>
          </div>
          <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
            {!supportConsentGloballyEnabled
              ? 'Disabled globally in Platform Config (/admin/config).'
              : detail.activeSupportConsent
                ? `Owner granted active consent until ${new Date(detail.activeSupportConsent.expires_at).toLocaleString()}.`
                : 'Disabled until Business Owner enables "Support Access (2h)" inside their workspace.'}
          </p>
          {inspectError && <p className="text-xs text-red-600">{inspectError}</p>}
          {inspectData && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-1.5 dark:border-amber-800/50 dark:bg-amber-950/20">
              <p className="font-bold text-amber-900 dark:text-amber-200">
                Read-Only Consented Snapshot Active
              </p>
              <p>Warehouses: {inspectData.warehouses.length} · Commodities: {inspectData.commodities.length}</p>
              <p>Invites: {inspectData.invitations.length} · Recent Submissions (metadata): {inspectData.recentSubmissionsMetadata.length} · Reports: {inspectData.recentReportsMetadata.length}</p>
            </div>
          )}
        </div>

        {/* SUPER_ADMIN Root Controls */}
        {isSuperAdmin && (
          <div className="rounded-xl border border-red-200 bg-red-50/40 p-3.5 space-y-3 dark:border-red-900/50 dark:bg-red-950/15">
            <p className="flex items-center gap-1.5 font-bold text-red-800 dark:text-red-300">
              <ShieldAlert className="h-4 w-4" />
              <span>Root Governance & DPDP Offboarding (SUPER_ADMIN Only)</span>
            </p>

            {nonOwnerMembers.length > 0 && (
              <div className="space-y-2 border-b border-red-200/70 pb-3 dark:border-red-900/40">
                <p className="font-semibold">Transfer Business Ownership</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <FloatingSelect
                    ariaLabel="Target new owner"
                    value={transferUserId}
                    onChange={setTransferUserId}
                    placeholder="Select active member..."
                    options={nonOwnerMembers.map((m) => ({
                      value: m.userId,
                      label: `${m.fullName || m.userId.slice(0, 8)} (${m.role})`,
                    }))}
                    triggerClassName="h-9 rounded-lg"
                  />
                  <input
                    type="text"
                    value={transferReason}
                    onChange={(e) => setTransferReason(e.target.value)}
                    placeholder="Transfer audit reason"
                    className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#181B20]"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingAction || !transferUserId}
                  onClick={() => void handleTransferOwner()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#15548A] bg-white px-3 text-xs font-bold text-[#15548A] disabled:opacity-40 dark:border-[#4B5563] dark:bg-[#181B20] dark:text-[#ECEEF2]"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Transfer Ownership</span>
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleOffboardingExport()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-bold text-[#202B36] dark:border-[#383F4B] dark:bg-[#181B20] dark:text-[#ECEEF2]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Offboarding Archive</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPurgeConfirmName('');
                  setPurgeReason('');
                  setPurgeDialogOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-300 bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Permanent DPDP Purge</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }, [
    detail,
    detailLoading,
    handleLaunchReadOnlyWorkspace,
    inspectData,
    inspectError,
    isSuperAdmin,
    launchingWorkspace,
    notesDraft,
    sandboxDraft,
    savingAction,
    statusReason,
    statusTarget,
    transferReason,
    transferUserId,
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Building2 className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Client Businesses Directory"
        subtitle="Manage mill lifecycle states, consented support inspection, and DPDP offboarding."
        actions={
          <button
            type="button"
            onClick={() => void loadList(true)}
            disabled={loading || refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        }
      />

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Business Updated"
        message={successMsg}
        onClose={() => setSuccessMsg(null)}
      />

      {supportTerminationNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200"
        >
          <span>{supportTerminationNotice}</span>
          <button
            type="button"
            onClick={() => setSupportTerminationNotice(null)}
            className="font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      {/* Search & Filter Strip */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#D7DEE7] bg-white p-3.5 dark:border-[#323843] dark:bg-[#181B20]">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search business name, owner, or ID..."
            className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white pl-9 pr-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
          />
        </div>
        <FloatingSelect
          ariaLabel="Filter status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: '', label: 'All Statuses' },
            { value: 'ACTIVE', label: 'ACTIVE' },
            { value: 'TRIAL', label: 'TRIAL' },
            { value: 'PENDING', label: 'PENDING' },
            { value: 'SUSPENDED', label: 'SUSPENDED' },
          ]}
          className="w-40"
          triggerClassName="h-10 rounded-xl"
        />
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            checked={sandboxOnly}
            onChange={(e) => setSandboxOnly(e.target.checked)}
          />
          <span>Sandbox only</span>
        </label>
      </div>

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(360px,1.05fr)] lg:items-start dhaanya-page-enter">
          <section className="overflow-hidden rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
            <div className="flex items-center justify-between border-b border-[#E5E9EF] px-4 py-3 dark:border-[#2A2F38]">
              <h2 className="text-sm font-bold">Onboarded Mills</h2>
              <span className="text-xs font-semibold tabular-nums text-[#64748B]">{businesses.length}</span>
            </div>
            <ul className="divide-y divide-[#E5E9EF] dark:divide-[#2A2F38] max-h-[65dvh] overflow-y-auto">
              {businesses.map((biz) => (
                <li key={biz.id}>
                  <button
                    type="button"
                    onClick={() => void loadDetail(biz.id)}
                    className={`w-full px-4 py-3.5 text-left transition-colors hover:bg-[#F7F8F7] dark:hover:bg-[#1E2229] ${
                      selectedId === biz.id ? 'bg-sky-50 dark:bg-[#232730]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm truncate">{biz.name}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {biz.supportConsentExpiresAt && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                            Consent Active
                          </span>
                        )}
                        <span className="rounded-full border border-[#D7DEE7] px-2 py-0.5 text-[10px] font-bold">
                          {biz.accountStatus}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 text-xs text-[#64748B] dark:text-[#9CA3AF]">
                      {biz.ownerName || 'Owner'} · {biz.counts.warehouses} warehouses · {biz.counts.employees} staff · {biz.counts.submissions} submissions
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="hidden lg:block rounded-2xl border border-[#D7DEE7] bg-white shadow-xs dark:border-[#323843] dark:bg-[#181B20]">
            {detailContent}
          </section>
        </div>
      )}

      <FloatingDetailModal
        isOpen={Boolean(selectedId)}
        title={detail?.business.name || 'Business Details'}
        onClose={() => setSelectedId(null)}
      >
        {detailContent}
      </FloatingDetailModal>

      <ConfirmDialog
        isOpen={purgeDialogOpen}
        title="Confirm Permanent DPDP Workspace Purge"
        detail={
          <div className="space-y-2 text-xs font-normal">
            <p className="font-bold text-red-700 dark:text-red-300">
              Permanently deletes warehouses, commodities, stock ledger entries, submissions, reports, and orphaned users for "{detail?.business.name}". Statutory GST invoices & 1-year audit logs remain preserved.
            </p>
            <input
              type="text"
              value={purgeConfirmName}
              onChange={(e) => setPurgeConfirmName(e.target.value)}
              placeholder={`Type exact name: ${detail?.business.name || ''}`}
              className="h-9 w-full rounded-lg border border-[#D7DEE7] bg-white px-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#181B20]"
            />
            <input
              type="text"
              value={purgeReason}
              onChange={(e) => setPurgeReason(e.target.value)}
              placeholder="Audit reason (e.g., DPDP closure / QA reset)"
              className="h-9 w-full rounded-lg border border-[#D7DEE7] bg-white px-2.5 text-xs dark:border-[#2A2F38] dark:bg-[#181B20]"
            />
          </div>
        }
        confirmLabel="Purge Workspace"
        cancelLabel="Cancel"
        isConfirming={savingAction}
        onCancel={() => setPurgeDialogOpen(false)}
        onConfirm={() => void handlePurgeConfirm()}
      />
    </div>
  );
};
