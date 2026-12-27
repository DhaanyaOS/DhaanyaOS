import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, RefreshCw, Plus } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { FloatingSelect } from '../../components/FloatingSelect';
import { SuccessDialog } from '../../components/SuccessDialog';
import { AdminSectionSkeleton } from '../../components/ShimmerSkeletons';
import {
  createAdminInvoice,
  getAdminBillingOverview,
  getAdminInvoices,
  updateBusinessSubscription,
} from '../../lib/adminApi';

export const AdminBillingPage: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);
  const [businesses, setBusinesses] = useState<
    Array<{ id: string; name: string; accountStatus: string; subscription: Record<string, unknown> | null }>
  >([]);
  const [invoices, setInvoices] = useState<Array<Record<string, unknown>>>([]);
  const [totalCollected, setTotalCollected] = useState(0);

  const [subBizId, setSubBizId] = useState('');
  const [subPlanId, setSubPlanId] = useState('');
  const [subStatus, setSubStatus] = useState<'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED'>('ACTIVE');

  const [invBizId, setInvBizId] = useState('');
  const [invLegalName, setInvLegalName] = useState('');
  const [invGstin, setInvGstin] = useState('');
  const [invNumber, setInvNumber] = useState('');
  const [invAmount, setInvAmount] = useState('');
  const [invGst, setInvGst] = useState('0');
  const [invMode, setInvMode] = useState<'UPI' | 'NEFT_RTGS' | 'CHEQUE' | 'CASH' | 'GATEWAY'>('UPI');
  const [invPeriodStart, setInvPeriodStart] = useState('2026-12-01');
  const [invPeriodEnd, setInvPeriodEnd] = useState('2026-12-31');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, invRes] = await Promise.all([getAdminBillingOverview(), getAdminInvoices()]);
      setPlans(ovRes.plans);
      setBusinesses(ovRes.businesses);
      setTotalCollected(ovRes.totalCollectedInr);
      setInvoices(invRes.invoices);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load billing overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const handleAssignPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subBizId || !subPlanId) return;
    setError(null);
    try {
      await updateBusinessSubscription(subBizId, { planId: subPlanId, status: subStatus });
      setSuccessMsg('Updated business subscription plan.');
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assign plan.');
    }
  };

  const handleRecordInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createAdminInvoice({
        businessIdRef: invBizId || null,
        billingLegalName: invLegalName.trim(),
        gstin: invGstin.trim() || null,
        invoiceNumber: invNumber.trim(),
        amountInr: Number(invAmount) || 0,
        gstAmountInr: Number(invGst) || 0,
        paymentMode: invMode,
        periodStart: invPeriodStart,
        periodEnd: invPeriodEnd,
      });
      setSuccessMsg(`Recorded invoice ${invNumber.trim()} (locked for 8-year Indian GST retention).`);
      setInvNumber('');
      setInvAmount('');
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record GST invoice.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<CreditCard className="h-7 w-7 text-[#15548A] dark:text-[#E5E7EB]" />}
        title="Plans & Statutory GST Payment Ledger"
        subtitle="Manage client plans and offline UPI/NEFT/GST invoices (retained 8 years separately from workspace purges)."
        actions={
          <button
            type="button"
            onClick={() => void loadBilling()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-white px-3.5 py-2 text-xs font-semibold dark:border-[#2A2F38] dark:bg-[#181B20]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      <SuccessDialog
        isOpen={Boolean(successMsg)}
        title="Billing Updated"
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
        <div className="space-y-6 dhaanya-page-enter">
          <div className="rounded-2xl border border-[#D7DEE7] bg-white p-4 text-xs dark:border-[#323843] dark:bg-[#181B20]">
            Total Collected (Recorded Ledger): <strong className="text-base">₹{totalCollected.toFixed(2)}</strong> · Invoices: <strong>{invoices.length}</strong>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Assign Plan */}
            <form
              onSubmit={handleAssignPlan}
              className="rounded-2xl border border-[#D7DEE7] bg-white p-5 space-y-3 text-xs dark:border-[#323843] dark:bg-[#181B20]"
            >
              <h2 className="text-sm font-bold">Assign Subscription Plan</h2>
              <FloatingSelect
                ariaLabel="Select business"
                value={subBizId}
                onChange={setSubBizId}
                placeholder="Select business..."
                options={businesses.map((b) => ({ value: b.id, label: b.name }))}
                triggerClassName="h-10 rounded-xl"
              />
              <FloatingSelect
                ariaLabel="Select plan"
                value={subPlanId}
                onChange={setSubPlanId}
                placeholder="Select plan tier..."
                options={plans.map((p) => ({
                  value: String(p.id),
                  label: `${String(p.name)} (₹${String(p.price_inr_monthly)}/mo)`,
                }))}
                triggerClassName="h-10 rounded-xl"
              />
              <FloatingSelect
                ariaLabel="Subscription status"
                value={subStatus}
                onChange={(v) => setSubStatus(v as 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED')}
                options={[
                  { value: 'TRIAL', label: 'TRIAL' },
                  { value: 'ACTIVE', label: 'ACTIVE' },
                  { value: 'GRACE', label: 'GRACE' },
                  { value: 'EXPIRED', label: 'EXPIRED' },
                ]}
                triggerClassName="h-10 rounded-xl"
              />
              <button
                type="submit"
                disabled={!subBizId || !subPlanId}
                className="inline-flex h-9 items-center rounded-xl bg-[#15548A] px-4 font-bold text-white disabled:opacity-50 dark:bg-[#2C313A]"
              >
                Save Plan Assignment
              </button>
            </form>

            {/* Record GST Invoice */}
            <form
              onSubmit={handleRecordInvoice}
              className="rounded-2xl border border-[#D7DEE7] bg-white p-5 space-y-3 text-xs dark:border-[#323843] dark:bg-[#181B20]"
            >
              <h2 className="text-sm font-bold">Record Offline Payment / GST Invoice</h2>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <FloatingSelect
                  ariaLabel="Optional business link"
                  value={invBizId}
                  onChange={setInvBizId}
                  placeholder="Business (optional)..."
                  options={businesses.map((b) => ({ value: b.id, label: b.name }))}
                  triggerClassName="h-9 rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={invNumber}
                  onChange={(e) => setInvNumber(e.target.value)}
                  placeholder="Invoice # (e.g. INV-2026-001)"
                  className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="text"
                  required
                  value={invLegalName}
                  onChange={(e) => setInvLegalName(e.target.value)}
                  placeholder="Legal Firm Name"
                  className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="text"
                  value={invGstin}
                  onChange={(e) => setInvGstin(e.target.value.toUpperCase())}
                  placeholder="GSTIN (optional)"
                  className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="number"
                  step="0.01"
                  required
                  value={invAmount}
                  onChange={(e) => setInvAmount(e.target.value)}
                  placeholder="Base Amount INR"
                  className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <input
                  type="number"
                  step="0.01"
                  value={invGst}
                  onChange={(e) => setInvGst(e.target.value)}
                  placeholder="GST Amount INR"
                  className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2.5 dark:border-[#2A2F38] dark:bg-[#13161B]"
                />
                <FloatingSelect
                  ariaLabel="Payment Mode"
                  value={invMode}
                  onChange={(v) => setInvMode(v as 'UPI' | 'NEFT_RTGS' | 'CHEQUE' | 'CASH' | 'GATEWAY')}
                  options={[
                    { value: 'UPI', label: 'UPI' },
                    { value: 'NEFT_RTGS', label: 'NEFT / RTGS' },
                    { value: 'CHEQUE', label: 'CHEQUE' },
                    { value: 'CASH', label: 'CASH' },
                    { value: 'GATEWAY', label: 'GATEWAY' },
                  ]}
                  triggerClassName="h-9 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="date"
                    value={invPeriodStart}
                    onChange={(e) => setInvPeriodStart(e.target.value)}
                    className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2 dark:border-[#2A2F38] dark:bg-[#13161B]"
                  />
                  <input
                    type="date"
                    value={invPeriodEnd}
                    onChange={(e) => setInvPeriodEnd(e.target.value)}
                    className="h-9 rounded-lg border border-[#D7DEE7] bg-white px-2 dark:border-[#2A2F38] dark:bg-[#13161B]"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#15548A] px-4 font-bold text-white dark:bg-[#2C313A]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Record Invoice</span>
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-[#D7DEE7] bg-white divide-y divide-[#E5E9EF] dark:border-[#323843] dark:bg-[#181B20] dark:divide-[#2A2F38]">
            {invoices.length === 0 ? (
              <p className="p-5 text-xs text-[#64748B]">No invoices recorded yet.</p>
            ) : (
              invoices.map((inv) => (
                <div key={String(inv.id)} className="flex flex-wrap items-center justify-between gap-2 p-4 text-xs">
                  <div>
                    <p className="font-bold">
                      {String(inv.invoice_number)} — {String(inv.billing_legal_name)}
                    </p>
                    <p className="text-[#64748B] dark:text-[#9CA3AF]">
                      {String(inv.payment_mode)} · Period: {String(inv.period_start)} to {String(inv.period_end)} · Tax Retention Until: {String(inv.retain_until)}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">
                    ₹{(Number(inv.amount_inr || 0) + Number(inv.gst_amount_inr || 0)).toFixed(2)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
