import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requirePlatformAdmin, requireSuperAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { recordPlatformAudit } from '../../lib/platform-audit.js';

export const adminBillingRouter = Router();

adminBillingRouter.use(requirePlatformAdmin);

const subscriptionUpdateSchema = z.object({
  planId: z.string().uuid('Valid planId UUID is required.'),
  status: z.enum(['TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED']),
  trialEndsAt: z.string().datetime().nullable().optional(),
  currentPeriodEndsAt: z.string().datetime().nullable().optional(),
});

const createInvoiceSchema = z.object({
  businessIdRef: z.string().uuid().nullable().optional(),
  billingLegalName: z.string().trim().min(2).max(150),
  gstin: z.string().trim().max(20).nullable().optional(),
  invoiceNumber: z.string().trim().min(3).max(60),
  amountInr: z.number().min(0).max(10_000_000),
  gstAmountInr: z.number().min(0).max(5_000_000).default(0),
  paymentMode: z.enum(['UPI', 'NEFT_RTGS', 'CHEQUE', 'CASH', 'GATEWAY']),
  referenceId: z.string().trim().max(120).nullable().optional(),
  paidAt: z.string().datetime().optional(),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * GET /api/admin/billing/overview
 */
adminBillingRouter.get('/overview', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [plansRes, subsRes, businessesRes, invoicesRes] = await Promise.all([
      supabaseAdmin.from('subscription_plans').select('*').order('price_inr_monthly', { ascending: true }),
      supabaseAdmin.from('business_subscriptions').select('*'),
      supabaseAdmin.from('businesses').select('id, name, account_status').order('name', { ascending: true }),
      supabaseAdmin
        .from('gst_payment_ledger')
        .select('amount_inr, gst_amount_inr, paid_at')
        .order('paid_at', { ascending: false })
        .limit(500),
    ]);

    const subMap = new Map<string, Record<string, unknown>>();
    for (const s of subsRes.data || []) {
      subMap.set(s.business_id, s);
    }

    const totalRevenueInr = (invoicesRes.data || []).reduce(
      (sum, inv) => sum + Number(inv.amount_inr || 0) + Number(inv.gst_amount_inr || 0),
      0
    );

    res.status(200).json({
      success: true,
      data: {
        plans: plansRes.data || [],
        businesses: (businessesRes.data || []).map((b) => ({
          id: b.id,
          name: b.name,
          accountStatus: b.account_status,
          subscription: subMap.get(b.id) ?? null,
        })),
        totalCollectedInr: Math.round(totalRevenueInr * 100) / 100,
        invoiceCount: (invoicesRes.data || []).length,
      },
    });
  } catch (err) {
    console.error('[Admin Billing] Overview failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load billing overview.', code: 'BILLING_ERROR' } });
  }
});

/**
 * GET /api/admin/billing/invoices
 */
adminBillingRouter.get('/invoices', async (_req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('gst_payment_ledger')
      .select('*')
      .order('paid_at', { ascending: false })
      .limit(200);

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'INVOICES_LOAD_FAILED' } });
      return;
    }

    res.status(200).json({ success: true, data: { invoices: data || [] } });
  } catch (err) {
    console.error('[Admin Billing] Invoices list failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load invoices.', code: 'INVOICES_ERROR' } });
  }
});

/**
 * PUT /api/admin/billing/businesses/:id/subscription
 * SUPER_ADMIN only.
 */
adminBillingRouter.put(
  '/businesses/:id/subscription',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = typeof req.params.id === 'string' ? req.params.id : '';
    const parsed = subscriptionUpdateSchema.safeParse(req.body);
    if (!parsed.success || !businessId) {
      res.status(400).json({
        success: false,
        error: { message: parsed.error?.issues[0]?.message || 'Invalid subscription payload.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const { data: updated, error } = await supabaseAdmin
        .from('business_subscriptions')
        .upsert(
          {
            business_id: businessId,
            plan_id: parsed.data.planId,
            status: parsed.data.status,
            trial_ends_at: parsed.data.trialEndsAt ?? null,
            current_period_ends_at: parsed.data.currentPeriodEndsAt ?? null,
            updated_by: req.platformAdmin!.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'business_id' }
        )
        .select('*')
        .single();

      if (error) {
        res.status(500).json({ success: false, error: { message: error.message, code: 'SUBSCRIPTION_SAVE_FAILED' } });
        return;
      }

      await recordPlatformAudit(req, {
        action: 'BUSINESS_SUBSCRIPTION_UPDATE',
        targetType: 'BILLING',
        targetId: businessId,
        targetBusinessId: businessId,
        diffJson: parsed.data,
        strict: true,
      });

      res.status(200).json({ success: true, data: { subscription: updated } });
    } catch (err) {
      console.error('[Admin Billing] Subscription update failed:', err);
      res.status(500).json({ success: false, error: { message: 'Failed to update subscription.', code: 'SUBSCRIPTION_ERROR' } });
    }
  }
);

/**
 * POST /api/admin/billing/invoices
 * SUPER_ADMIN only: records an offline UPI/NEFT/GST payment with 8-year tax retention.
 */
adminBillingRouter.post(
  '/invoices',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = createInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { message: parsed.error.issues[0]?.message || 'Invalid invoice payload.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    if (parsed.data.periodEnd < parsed.data.periodStart) {
      res.status(400).json({
        success: false,
        error: { message: 'periodEnd cannot be earlier than periodStart.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const paidAt = parsed.data.paidAt || new Date().toISOString();
      const { data: created, error } = await supabaseAdmin
        .from('gst_payment_ledger')
        .insert({
          business_id_ref: parsed.data.businessIdRef ?? null,
          billing_legal_name: parsed.data.billingLegalName,
          gstin: parsed.data.gstin ?? null,
          invoice_number: parsed.data.invoiceNumber,
          amount_inr: parsed.data.amountInr,
          gst_amount_inr: parsed.data.gstAmountInr,
          payment_mode: parsed.data.paymentMode,
          reference_id: parsed.data.referenceId ?? null,
          paid_at: paidAt,
          period_start: parsed.data.periodStart,
          period_end: parsed.data.periodEnd,
          recorded_by: req.platformAdmin!.userId,
        })
        .select('*')
        .single();

      if (error) {
        const isDuplicate = error.code === '23505';
        res.status(isDuplicate ? 409 : 500).json({
          success: false,
          error: {
            message: isDuplicate ? 'Invoice number already exists.' : error.message,
            code: isDuplicate ? 'DUPLICATE_INVOICE' : 'INVOICE_CREATE_FAILED',
          },
        });
        return;
      }

      await recordPlatformAudit(req, {
        action: 'GST_INVOICE_RECORD',
        targetType: 'BILLING',
        targetId: created.id,
        targetBusinessId: parsed.data.businessIdRef ?? null,
        diffJson: {
          invoiceNumber: created.invoice_number,
          amountInr: created.amount_inr,
          gstAmountInr: created.gst_amount_inr,
          retainUntil: created.retain_until,
        },
        strict: true,
      });

      res.status(201).json({ success: true, data: { invoice: created } });
    } catch (err) {
      console.error('[Admin Billing] Create invoice failed:', err);
      res.status(500).json({ success: false, error: { message: 'Failed to record invoice.', code: 'INVOICE_ERROR' } });
    }
  }
);
