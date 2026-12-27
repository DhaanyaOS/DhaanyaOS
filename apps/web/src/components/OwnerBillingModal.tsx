import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  CreditCard,
  Loader2,
  RefreshCw,
  ReceiptText,
  Warehouse as WarehouseIcon,
  UsersRound,
  CalendarClock,
  CheckCircle2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { FloatingModalPortal } from './FloatingModalPortal';
import { useTranslation } from '../i18n/LanguageContext';
import { BusinessBillingDetailResponse, getBusinessBilling } from '../lib/api';

interface OwnerBillingModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function getBillingStatusTone(status?: string | null): string {
  switch ((status || '').toUpperCase()) {
    case 'ACTIVE':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-300';
    case 'TRIAL':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-300';
    case 'GRACE':
      return 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/35 dark:text-amber-300';
    case 'EXPIRED':
    case 'SUSPENDED':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/35 dark:text-red-300';
    default:
      return 'border-[#D7DEE7] bg-[#F7F8F7] text-[#475569] dark:border-[#323843] dark:bg-[#13161B] dark:text-[#D1D5DB]';
  }
}

function formatBillingDate(value?: string | null): string {
  if (!value) return 'Not set';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Floating Owner modal displaying the business's active subscription plan, quota usage,
 * and recorded GST billing ledger invoices.
 */
export const OwnerBillingModal: React.FC<OwnerBillingModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();
  const titleId = useId();
  const [data, setData] = useState<BusinessBillingDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBilling = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await getBusinessBilling();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load plan & billing status.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadBilling(false);
  }, [isOpen, loadBilling]);

  const effectiveStatus =
    data?.subscription.status || data?.business.accountStatus || null;
  const plan = data?.subscription.plan;

  return (
    <FloatingModalPortal
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      backdropClassName="z-[110] bg-slate-900/35 dark:bg-slate-950/60 backdrop-blur-[3px] overscroll-contain"
      panelClassName="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#CBD5E1] bg-white shadow-[0_22px_54px_-10px_rgba(21,84,138,0.3),0_8px_20px_-6px_rgba(15,23,42,0.16)] ring-1 ring-[#15548A]/10 dark:border-[#383F4B] dark:bg-[#181B20] dark:shadow-[0_26px_58px_-10px_rgba(0,0,0,0.8)] dark:ring-[#4B5563]/20"
    >
      {/* Modal Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E5E9EF] px-5 py-4 dark:border-[#2A2F38]">
        <div className="flex items-start gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#15548A]/10 text-[#15548A] dark:bg-[#2A2F38] dark:text-[#F4C452]">
            <CreditCard className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="mb-1 h-1 w-7 rounded-full bg-[#F4B51B]" aria-hidden="true" />
            <h2
              id={titleId}
              className="truncate text-base font-extrabold tracking-tight text-[#202B36] dark:text-[#ECEEF2]"
            >
              Plan &amp; Billing Status
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
              Subscription tier, workspace limits, and GST payment history
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading || refreshing}
            onClick={() => void loadBilling(true)}
            aria-label="Refresh billing status"
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-2.5 text-xs font-semibold text-[#475569] transition-colors hover:text-[#15548A] disabled:opacity-60 dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:text-[#F4C452]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{refreshing ? 'Refreshing' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.workspace.closeDialog}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] text-[#64748B] transition-colors hover:text-[#202B36] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#9CA3AF] dark:hover:text-[#ECEEF2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Modal Body */}
      <div className="space-y-4 overflow-y-auto p-5 text-xs sm:text-sm text-[#334155] dark:text-[#D1D5DB]">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#64748B] dark:text-[#9CA3AF]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading subscription plan &amp; billing status...</span>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 space-y-2">
            <p className="font-semibold">{error}</p>
            <button
              type="button"
              onClick={() => void loadBilling(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-bold text-red-700 dark:border-red-700 dark:bg-[#181B20] dark:text-red-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : data ? (
          <>
            {data.business.accountStatus.toUpperCase() === 'SUSPENDED' && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-800/70 dark:bg-red-950/35 dark:text-red-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-extrabold">Workspace Account Suspended</p>
                  <p className="opacity-90">
                    {data.business.statusReason
                      ? `Reason: ${data.business.statusReason}. `
                      : ''}
                    Operational stock/warehouse modules are paused, while billing status and 2h Support Access remain available.
                  </p>
                </div>
              </div>
            )}

            {/* Current Plan Overview Card */}
            <div className="rounded-2xl border border-[#E5E9EF] bg-[#F7F8F7] p-4 dark:border-[#2A2F38] dark:bg-[#13161B] space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#9CA3AF]">
                    {data.business.name}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
                      {plan ? plan.name : 'Standard Workspace (Plan Pending Assignment)'}
                    </h3>
                    {plan?.code && (
                      <span className="rounded-lg border border-[#D7DEE7] bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#15548A] dark:border-[#323843] dark:bg-[#181B20] dark:text-[#F4C452]">
                        {plan.code}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {effectiveStatus && (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider ${getBillingStatusTone(
                        effectiveStatus
                      )}`}
                    >
                      {effectiveStatus === 'ACTIVE' || effectiveStatus === 'TRIAL' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {data.subscription.status
                          ? `Plan: ${data.subscription.status}`
                          : `Account: ${data.business.accountStatus}`}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3 text-xs">
                <div className="rounded-xl border border-[#E5E9EF] bg-white px-3 py-2.5 dark:border-[#2A2F38] dark:bg-[#181B20]">
                  <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                    Monthly Tariff
                  </p>
                  <p className="mt-0.5 font-extrabold text-[#202B36] dark:text-[#ECEEF2]">
                    {plan
                      ? plan.priceInrMonthly === 0
                        ? '₹0 / month (Pilot)'
                        : `${formatInr(plan.priceInrMonthly)} / month`
                      : 'Not configured'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E9EF] bg-white px-3 py-2.5 dark:border-[#2A2F38] dark:bg-[#181B20]">
                  <p className="flex items-center gap-1 text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                    <CalendarClock className="h-3 w-3" />
                    <span>
                      {data.subscription.status === 'TRIAL' ? 'Trial Ends' : 'Current Period Ends'}
                    </span>
                  </p>
                  <p className="mt-0.5 font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {data.subscription.status === 'TRIAL'
                      ? formatBillingDate(data.subscription.trialEndsAt)
                      : formatBillingDate(data.subscription.currentPeriodEndsAt)}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E9EF] bg-white px-3 py-2.5 dark:border-[#2A2F38] dark:bg-[#181B20]">
                  <p className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                    Workspace Account
                  </p>
                  <p className="mt-0.5 font-bold text-[#202B36] dark:text-[#ECEEF2]">
                    {data.business.accountStatus}
                  </p>
                </div>
              </div>

              {data.business.statusReason && (
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                  Note: {data.business.statusReason}
                </p>
              )}
            </div>

            {/* Quota & Usage */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                {
                  label: 'Warehouses Used',
                  icon: WarehouseIcon,
                  used: data.usage.warehouses,
                  max: data.limits.maxWarehouses,
                },
                {
                  label: 'Active Employees',
                  icon: UsersRound,
                  used: data.usage.employees,
                  max: data.limits.maxEmployees,
                },
              ].map((quota) => {
                const Icon = quota.icon;
                const pct =
                  quota.max && quota.max > 0
                    ? Math.min(100, Math.round((quota.used / quota.max) * 100))
                    : null;
                return (
                  <div
                    key={quota.label}
                    className="rounded-2xl border border-[#E5E9EF] bg-white p-3.5 dark:border-[#2A2F38] dark:bg-[#13161B]/70 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-[#475569] dark:text-[#D1D5DB]">
                        <Icon className="h-3.5 w-3.5 text-[#15548A] dark:text-[#F4C452]" />
                        <span>{quota.label}</span>
                      </span>
                      <span className="font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                        {quota.used} / {quota.max !== null ? quota.max : 'Unlimited'}
                      </span>
                    </div>
                    {pct !== null && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E9EF] dark:bg-[#2A2F38]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct >= 90
                              ? 'bg-red-500'
                              : pct >= 70
                                ? 'bg-amber-500'
                                : 'bg-[#15548A] dark:bg-[#F4B51B]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {data.limits.maxDailySubmissions !== null && (
              <div className="rounded-xl border border-[#E5E9EF] bg-[#F7F8F7] px-3.5 py-2.5 text-xs text-[#475569] dark:border-[#2A2F38] dark:bg-[#13161B] dark:text-[#D1D5DB]">
                Daily Stock Submission Quota:{' '}
                <strong className="text-[#202B36] dark:text-[#ECEEF2]">
                  {data.limits.maxDailySubmissions} submissions / day
                </strong>
              </div>
            )}

            {/* GST Payment / Invoice History */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#475569] dark:text-[#D1D5DB]">
                  <ReceiptText className="h-3.5 w-3.5 text-[#15548A] dark:text-[#F4C452]" />
                  <span>Payment &amp; GST Invoices</span>
                </h4>
                <span className="text-[11px] font-semibold text-[#64748B] dark:text-[#9CA3AF]">
                  {data.invoices.length} recorded
                </span>
              </div>

              {data.invoices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D7DEE7] px-4 py-4 text-center text-xs text-[#64748B] dark:border-[#2A2F38] dark:text-[#9CA3AF]">
                  No GST payment invoices have been recorded for this business yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E5E9EF] overflow-hidden rounded-xl border border-[#E5E9EF] dark:divide-[#2A2F38] dark:border-[#2A2F38]">
                  {data.invoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-white px-3.5 py-2.5 text-xs dark:bg-[#13161B]/70"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-[#202B36] dark:text-[#ECEEF2]">
                          {inv.invoiceNumber} — {inv.billingLegalName}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#9CA3AF]">
                          {inv.paymentMode} · Paid {formatBillingDate(inv.paidAt)} · Period:{' '}
                          {inv.periodStart} to {inv.periodEnd}
                          {inv.gstin ? ` · GSTIN: ${inv.gstin}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-extrabold tabular-nums text-[#202B36] dark:text-[#ECEEF2]">
                          {formatInr(inv.totalAmountInr)}
                        </p>
                        {inv.gstAmountInr > 0 && (
                          <p className="text-[10px] text-[#64748B] dark:text-[#9CA3AF]">
                            Base {formatInr(inv.amountInr)} + GST {formatInr(inv.gstAmountInr)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </FloatingModalPortal>
  );
};
