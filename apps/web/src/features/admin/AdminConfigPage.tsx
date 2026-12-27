import React, { useCallback, useEffect, useState } from 'react';
import { Sliders, RefreshCw, Save } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import { getAdminConfig, updateAdminSetting } from '../../lib/adminApi';

export const AdminConfigPage: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [requireCode, setRequireCode] = useState(false);
  const [publicRegistrationEnabled, setPublicRegistrationEnabled] = useState(true);
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [minAppVersion, setMinAppVersion] = useState('1.1.0');
  const [officerName, setOfficerName] = useState('');
  const [officerEmail, setOfficerEmail] = useState('');
  const [officerDesignation, setOfficerDesignation] = useState('Grievance Officer — DhaanyaOS');
  const [clientFeedbackFlag, setClientFeedbackFlag] = useState(true);
  const [supportConsentFlag, setSupportConsentFlag] = useState(true);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAdminConfig();
      const s = res.settings || {};
      const gate = (s.onboarding_gate || {}) as {
        requireCode?: boolean;
        publicRegistrationEnabled?: boolean;
      };
      const maint = (s.maintenance_mode || {}) as {
        enabled?: boolean;
        message?: string;
        minAppVersion?: string;
      };
      const officer = (s.grievance_officer || {}) as {
        name?: string;
        email?: string;
        designation?: string;
      };
      const flags = (s.global_feature_flags || {}) as {
        clientFeedback?: boolean;
        supportConsentToggle?: boolean;
      };

      setRequireCode(Boolean(gate.requireCode));
      setPublicRegistrationEnabled(gate.publicRegistrationEnabled !== false);
      setMaintenanceEnabled(Boolean(maint.enabled));
      setMaintenanceMessage(maint.message || '');
      setMinAppVersion(maint.minAppVersion || '1.1.0');
      setOfficerName(officer.name || '');
      setOfficerEmail(officer.email || '');
      setOfficerDesignation(officer.designation || 'Grievance Officer — DhaanyaOS');
      setClientFeedbackFlag(flags.clientFeedback !== false);
      setSupportConsentFlag(flags.supportConsentToggle !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load platform settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async (key: string, payload: Record<string, unknown>, label: string) => {
    setSavingKey(key);
    setError(null);
    try {
      await updateAdminSetting(key, payload);
      setSuccessMsg(`${label} saved cleanly.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to save ${label}.`);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Sliders className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Platform Config, Flags & Grievance Contact"
        subtitle="Manage onboarding gating, maintenance banners, feature toggles, and statutory Grievance Officer contact."
        actions={
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Settings Updated"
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
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 dhaanya-page-enter">
          {/* Grievance Officer (SPDI Rule 5(9) / DPDP Sec 13) */}
          <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3 text-xs">
            <h2 className="text-sm font-bold">Grievance Officer (SPDI Rule 5(9) & DPDP Sec 13)</h2>
            <p className="text-[#64748B] dark:text-[#9CA3AF]">
              Displayed live inside the Privacy, DPA & Grievance Officer modal across Login, Register, and Workspaces.
            </p>
            <input
              type="text"
              value={officerName}
              onChange={(e) => setOfficerName(e.target.value)}
              placeholder="Officer Name"
              className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
            />
            <input
              type="email"
              value={officerEmail}
              onChange={(e) => setOfficerEmail(e.target.value)}
              placeholder="Official Grievance Email"
              className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
            />
            <input
              type="text"
              value={officerDesignation}
              onChange={(e) => setOfficerDesignation(e.target.value)}
              placeholder="Designation"
              className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
            />
            <button
              type="button"
              disabled={savingKey === 'grievance_officer'}
              onClick={() =>
                void handleSave(
                  'grievance_officer',
                  { name: officerName, email: officerEmail, designation: officerDesignation },
                  'Grievance Officer'
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Grievance Contact</span>
            </button>
          </section>

          {/* Onboarding Gate */}
          <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3 text-xs">
            <h2 className="text-sm font-bold">Onboarding & Registration Gate</h2>
            <p className="text-[#64748B] dark:text-[#9CA3AF]">
              Keep open during open testing, or require Onboarding Codes generated in /admin/onboarding.
            </p>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={requireCode}
                onChange={(e) => setRequireCode(e.target.checked)}
              />
              <span>Require Business Onboarding Invite Code on /onboarding</span>
            </label>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={publicRegistrationEnabled}
                onChange={(e) => setPublicRegistrationEnabled(e.target.checked)}
              />
              <span>Allow Public Account Registration</span>
            </label>
            <button
              type="button"
              disabled={savingKey === 'onboarding_gate'}
              onClick={() =>
                void handleSave(
                  'onboarding_gate',
                  { requireCode, publicRegistrationEnabled },
                  'Onboarding Gate'
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Onboarding Gate</span>
            </button>
          </section>

          {/* Maintenance Mode */}
          <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3 text-xs">
            <h2 className="text-sm font-bold">Maintenance Banner & Min Version</h2>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={maintenanceEnabled}
                onChange={(e) => setMaintenanceEnabled(e.target.checked)}
              />
              <span>Show Maintenance Warning Banner Across Workspaces</span>
            </label>
            <input
              type="text"
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              placeholder="e.g., Scheduled DB update tonight 11:30 PM IST (5 min)"
              className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
            />
            <input
              type="text"
              value={minAppVersion}
              onChange={(e) => setMinAppVersion(e.target.value)}
              placeholder="Min App Version (e.g. 1.1.0)"
              className="h-10 w-full rounded-xl border border-[#D7DEE7] bg-white px-3 dark:border-[#2A2F38] dark:bg-[#13161B]"
            />
            <button
              type="button"
              disabled={savingKey === 'maintenance_mode'}
              onClick={() =>
                void handleSave(
                  'maintenance_mode',
                  { enabled: maintenanceEnabled, message: maintenanceMessage, minAppVersion },
                  'Maintenance Mode'
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Maintenance Settings</span>
            </button>
          </section>

          {/* Global Feature Flags */}
          <section className="rounded-2xl border border-[#D7DEE7] bg-white p-5 shadow-xs dark:border-[#323843] dark:bg-[#181B20] space-y-3 text-xs">
            <h2 className="text-sm font-bold">Global Client Controls</h2>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={clientFeedbackFlag}
                onChange={(e) => setClientFeedbackFlag(e.target.checked)}
              />
              <span>Enable In-App Client Feedback Button</span>
            </label>
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={supportConsentFlag}
                onChange={(e) => setSupportConsentFlag(e.target.checked)}
              />
              <span>Enable Owner Support Inspection Consent Toggle (2h)</span>
            </label>
            <button
              type="button"
              disabled={savingKey === 'global_feature_flags'}
              onClick={() =>
                void handleSave(
                  'global_feature_flags',
                  { clientFeedback: clientFeedbackFlag, supportConsentToggle: supportConsentFlag },
                  'Global Feature Flags'
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Feature Flags</span>
            </button>
          </section>
        </div>
      )}
    </div>
  );
};
