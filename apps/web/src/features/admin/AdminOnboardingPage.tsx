import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, RefreshCw, Plus, Copy, Check } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  createAdminOnboardingCode,
  getAdminOnboardingCodes,
  getAdminOnboardingInvites,
  getAdminUnboardedUsers,
  revokeAdminOnboardingInvite,
  toggleAdminOnboardingCode,
} from '../../lib/adminApi';

export const AdminOnboardingPage: React.FC = () => {
  const [tab, setTab] = useState<'codes' | 'invites' | 'unboarded'>('codes');
  const [loading, setLoading] = useState(true);
  const [codes, setCodes] = useState<Array<Record<string, unknown>>>([]);
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof getAdminOnboardingInvites>>['invitations']>([]);
  const [unboarded, setUnboarded] = useState<Awaited<ReturnType<typeof getAdminUnboardedUsers>>['users']>([]);
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [maxUses, setMaxUses] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, iRes, uRes] = await Promise.all([
        getAdminOnboardingCodes(),
        getAdminOnboardingInvites('PENDING'),
        getAdminUnboardedUsers(),
      ]);
      setCodes(cRes.codes);
      setInvites(iRes.invitations);
      setUnboarded(uRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCode.trim().length < 4) {
      setError('Code must be at least 4 characters.');
      return;
    }
    setError(null);
    try {
      await createAdminOnboardingCode({
        code: newCode.trim().toUpperCase(),
        label: newLabel.trim() || undefined,
        maxUses,
      });
      setNewCode('');
      setNewLabel('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create onboarding code.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<UserPlus className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Onboarding & Invite Diagnostics"
        subtitle="Manage business invite codes, stuck employee invitations, and unboarded Auth accounts."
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
            ['codes', `Onboarding Codes (${codes.length})`],
            ['invites', `Pending Employee Invites (${invites.length})`],
            ['unboarded', `Unboarded Users (${unboarded.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              tab === id
                ? 'bg-[#15548A] text-white dark:bg-[#2C313A] dark:text-[#F4C452]'
                : 'border border-[#D7DEE7] bg-white text-[#475569] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#D1D5DB]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div key={tab} className="dhaanya-page-enter space-y-4">
          {tab === 'codes' && (
            <>
              <form
                onSubmit={handleCreateCode}
                className="grid grid-cols-1 gap-3 rounded-2xl border border-[#D7DEE7] bg-white p-4 sm:grid-cols-4 dark:border-[#323843] dark:bg-[#181B20]"
              >
                <input
                  type="text"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. LATUR-MILL)"
                  className="h-10 rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="Client label (optional)"
                  className="h-10 rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Math.max(1, Number(e.target.value) || 1))}
                  className="h-10 rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white dark:bg-[#2C313A]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Code</span>
                </button>
              </form>

              <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
                {codes.length === 0 ? (
                  <p className="p-5 text-xs text-[#64748B]">No onboarding codes generated yet.</p>
                ) : (
                  codes.map((c) => {
                    const id = String(c.id);
                    const code = String(c.code);
                    const active = Boolean(c.is_active);
                    return (
                      <div key={id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                        <div>
                          <p className="font-mono font-bold text-sm">{code}</p>
                          <p className="text-[#64748B] dark:text-[#9CA3AF]">
                            {String(c.label || 'No label')} · Uses: {String(c.uses_count)}/{String(c.max_uses)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(code);
                              setCopiedId(id);
                              setTimeout(() => setCopiedId(null), 1500);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D7DEE7] px-2.5 py-1.5 font-semibold dark:border-[#2A2F38]"
                          >
                            {copiedId === id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                            <span>Copy</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleAdminOnboardingCode(id, !active).then(loadAll)}
                            className={`rounded-lg px-2.5 py-1.5 font-bold ${
                              active
                                ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                            }`}
                          >
                            {active ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'invites' && (
            <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
              {invites.length === 0 ? (
                <p className="p-5 text-xs text-[#64748B]">No pending employee invitations.</p>
              ) : (
                invites.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                    <div>
                      <p className="font-bold">
                        {inv.fullName} — <span className="text-[#15548A] dark:text-[#F4C452]">{inv.businessName}</span>
                      </p>
                      <p className="text-[#64748B] dark:text-[#9CA3AF]">
                        Phone: {inv.phone || 'Not provided'} · Expires: {new Date(inv.expiresAt).toLocaleString()} {inv.isExpired ? '(EXPIRED)' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void revokeAdminOnboardingInvite(inv.id).then(loadAll)}
                      className="rounded-lg border border-red-300 px-3 py-1.5 font-bold text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300"
                    >
                      Revoke Stuck Invite
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'unboarded' && (
            <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
              {unboarded.length === 0 ? (
                <p className="p-5 text-xs text-[#64748B]">All registered Auth users have completed onboarding.</p>
              ) : (
                unboarded.map((u) => (
                  <div key={u.id} className="p-4 text-xs space-y-1">
                    <p className="font-bold">{u.fullName || u.email || u.id}</p>
                    <p className="text-[#64748B] dark:text-[#9CA3AF]">
                      {u.email || 'Phone-auth user'} · Confirmed: {u.emailConfirmedAt ? 'Yes' : 'Pending email verification'} · Created: {new Date(u.createdAt).toLocaleString()}
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
