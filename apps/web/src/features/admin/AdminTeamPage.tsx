import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  addAdminTeamMember,
  getAdminTeam,
  PlatformAdminMember,
  updateAdminTeamMember,
} from '../../lib/adminApi';

export const AdminTeamPage: React.FC = () => {
  const [admins, setAdmins] = useState<PlatformAdminMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'PLATFORM_ADMIN' | 'SUPER_ADMIN'>('PLATFORM_ADMIN');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminTeam();
      setAdmins(res.admins);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform team.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await addAdminTeamMember({ email: email.trim(), fullName: fullName.trim(), role });
      setSuccessMsg(`Added ${fullName.trim()} as ${role}.`);
      setEmail('');
      setFullName('');
      await loadTeam();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add operator.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (member: PlatformAdminMember) => {
    setError(null);
    try {
      await updateAdminTeamMember(member.id, { isActive: !member.is_active });
      await loadTeam();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const handleChangeRole = async (
    member: PlatformAdminMember,
    nextRole: 'PLATFORM_ADMIN' | 'SUPER_ADMIN'
  ) => {
    setError(null);
    try {
      await updateAdminTeamMember(member.id, { role: nextRole });
      await loadTeam();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ShieldCheck className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Platform Team Governance"
        subtitle="Manage SUPER_ADMIN and PLATFORM_ADMIN operators. At least one active SUPER_ADMIN is locked at the database level."
        actions={
          <button
            type="button"
            onClick={() => void loadTeam()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Platform Team Updated"
        message={successMsg}
        onClose={() => setSuccessMsg(null)}
      />

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200">
          {error}
        </p>
      )}

      <form
        onSubmit={handleAdd}
        className="grid grid-cols-1 gap-3 rounded-2xl border border-[#D7DEE7] bg-white p-4 sm:grid-cols-4 dark:border-[#323843] dark:bg-[#181B20]"
      >
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Registered operator email"
          className="h-10 rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
        />
        <input
          type="text"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Full name"
          className="h-10 rounded-xl border border-[#D7DEE7] bg-white px-3 text-xs dark:border-[#2A2F38] dark:bg-[#13161B]"
        />
        <FloatingSelect
          ariaLabel="Operator Role"
          value={role}
          onChange={(v) => setRole(v as 'PLATFORM_ADMIN' | 'SUPER_ADMIN')}
          options={[
            { value: 'PLATFORM_ADMIN', label: 'PLATFORM_ADMIN (Ops)' },
            { value: 'SUPER_ADMIN', label: 'SUPER_ADMIN (Root)' },
          ]}
          triggerClassName="h-10 rounded-xl"
        />
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#15548A] px-4 text-xs font-bold text-white disabled:opacity-50 dark:bg-[#2C313A]"
        >
          <Plus className="h-4 w-4" />
          <span>Add Operator</span>
        </button>
      </form>

      {loading ? (
        <AdminSectionSkeleton />
      ) : (
        <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38] dhaanya-page-enter">
          {admins.map((member) => (
            <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div>
                <p className="font-bold text-sm">{member.full_name}</p>
                <p className="text-[#64748B] dark:text-[#9CA3AF]">
                  {member.email || member.user_id} · {member.is_active ? 'Active' : 'Suspended'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <FloatingSelect
                  ariaLabel={`Role for ${member.full_name}`}
                  value={member.role}
                  onChange={(val) =>
                    void handleChangeRole(member, val as 'PLATFORM_ADMIN' | 'SUPER_ADMIN')
                  }
                  options={[
                    { value: 'PLATFORM_ADMIN', label: 'PLATFORM_ADMIN' },
                    { value: 'SUPER_ADMIN', label: 'SUPER_ADMIN' },
                  ]}
                  className="w-40"
                  triggerClassName="h-8 rounded-lg text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => void handleToggleActive(member)}
                  className={`rounded-lg px-3 py-1.5 font-bold ${
                    member.is_active
                      ? 'border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300'
                      : 'border border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  {member.is_active ? 'Deactivate' : 'Reactivate'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
