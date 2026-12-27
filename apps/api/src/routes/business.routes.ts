import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { fetchActivePlatformAdmin } from '../middleware/platform-admin.js';
import { isOwnerOrAdminRole, resolveCallerActiveMembership } from '../lib/membership.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';
import { isSupportConsentGloballyEnabled } from '../lib/support-context.js';

export const businessRouter = Router();

// Validation schema for creating a new business
const createBusinessSchema = z.object({
  name: z
    .string({ required_error: 'Business name is required' })
    .trim()
    .min(2, 'Business name must be at least 2 characters')
    .max(100, 'Business name must not exceed 100 characters'),
  businessType: z.enum(['DAL_MILL', 'TRADING', 'BOTH'], {
    errorMap: () => ({
      message: 'Invalid business type. Must be DAL_MILL, TRADING, or BOTH',
    }),
  }),
  defaultLanguage: z.enum(['en', 'hi', 'mr'], {
    errorMap: () => ({
      message: 'Invalid default language. Must be en, hi, or mr',
    }),
  }),
  onboardingCode: z.string().trim().max(40).optional(),
});

/**
 * POST /api/businesses
 * Creates a new business with the authenticated user as OWNER using the PostgreSQL RPC:
 * public.create_business_with_owner(p_name, p_business_type, p_default_language)
 */
businessRouter.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication token missing.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  // 1. Validate request body with Zod
  const validationResult = createBusinessSchema.safeParse(req.body);
  if (!validationResult.success) {
    const issue = validationResult.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid business payload.',
        code: 'VALIDATION_ERROR',
        details: validationResult.error.format(),
      },
    });
    return;
  }

  const { name, businessType, defaultLanguage, onboardingCode } = validationResult.data;

  // 2. Check optional platform onboarding code gate (open by default unless enabled in /admin/config)
  let matchedCodeRow: { id: string; uses_count: number; max_uses: number } | null = null;
  try {
    const { data: gateSetting } = await supabaseAdmin
      .from('platform_settings')
      .select('value_json')
      .eq('key', 'onboarding_gate')
      .maybeSingle();

    const gateVal = (gateSetting?.value_json || {}) as { requireCode?: boolean };
    if (gateVal.requireCode) {
      const normalizedCode = (onboardingCode || '').trim().toUpperCase();
      if (!normalizedCode) {
        res.status(403).json({
          success: false,
          error: {
            message: 'An invite onboarding code is currently required to create a new business.',
            code: 'ONBOARDING_CODE_REQUIRED',
          },
        });
        return;
      }

      const { data: codeRow } = await supabaseAdmin
        .from('business_onboarding_codes')
        .select('id, uses_count, max_uses, expires_at, is_active')
        .eq('code', normalizedCode)
        .eq('is_active', true)
        .maybeSingle();

      const isExpired = Boolean(codeRow?.expires_at && new Date(codeRow.expires_at).getTime() <= Date.now());
      if (!codeRow || isExpired || codeRow.uses_count >= codeRow.max_uses) {
        res.status(403).json({
          success: false,
          error: {
            message: 'This onboarding code is invalid, expired, or has reached its usage limit.',
            code: 'INVALID_ONBOARDING_CODE',
          },
        });
        return;
      }
      matchedCodeRow = { id: codeRow.id, uses_count: codeRow.uses_count, max_uses: codeRow.max_uses };
    }
  } catch (gateErr) {
    console.warn('[Business Route] Onboarding gate check skipped:', gateErr);
  }

  // 3. Create scoped Supabase client with user's access token (so auth.uid() resolves)
  const userClient = createUserSupabaseClient(token);

  try {
    // 3. Existing user handling: Check if the user already has an active business membership
    const { data: existingMemberships, error: checkError } = await userClient
      .from('business_memberships')
      .select('id, business_id, role')
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .limit(1);

    if (checkError) {
      console.warn('[Business Route] Membership pre-check notice:', checkError.message);
    } else if (existingMemberships && existingMemberships.length > 0) {
      res.status(409).json({
        success: false,
        error: {
          message: 'User already has an active business membership.',
          code: 'BUSINESS_ALREADY_EXISTS',
          businessId: existingMemberships[0].business_id,
        },
      });
      return;
    }

    // 4. Call existing PostgreSQL RPC with user's context
    const { data, error: rpcError } = await userClient.rpc('create_business_with_owner', {
      p_name: name,
      p_business_type: businessType,
      p_default_language: defaultLanguage,
    });

    if (rpcError) {
      console.error('[Business Route] create_business_with_owner RPC error:', rpcError);
      res.status(400).json({
        success: false,
        error: {
          message: rpcError.message || 'Failed to create business.',
          code: rpcError.code || 'BUSINESS_CREATION_FAILED',
        },
      });
      return;
    }

    // Extract businessId from scalar UUID or record
    const businessId =
      typeof data === 'string'
        ? data
        : data && typeof data === 'object' && 'id' in data
        ? (data as { id: string }).id
        : typeof data === 'object' && data !== null && 'business_id' in data
        ? (data as { business_id: string }).business_id
        : data;

    if (matchedCodeRow) {
      await supabaseAdmin
        .from('business_onboarding_codes')
        .update({ uses_count: matchedCodeRow.uses_count + 1 })
        .eq('id', matchedCodeRow.id);
    }

    res.status(201).json({
      success: true,
      businessId,
      data: {
        businessId,
      },
    });
  } catch (err) {
    console.error('[Business Route] Unexpected error creating business:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error during business setup.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

export interface BusinessBillingSummaryPayload {
  assigned: boolean;
  status: 'TRIAL' | 'ACTIVE' | 'GRACE' | 'EXPIRED' | null;
  planCode: string | null;
  planName: string | null;
  priceInrMonthly: number | null;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
}

interface JoinedSubscriptionPlan {
  id: string;
  code: string;
  name: string;
  max_warehouses: number | null;
  max_employees: number | null;
  price_inr_monthly: number | string;
  is_active: boolean;
}

function unwrapJoinedPlan(raw: unknown): JoinedSubscriptionPlan | null {
  if (!raw) return null;
  const item = Array.isArray(raw) ? raw[0] : raw;
  if (!item || typeof item !== 'object') return null;
  return item as JoinedSubscriptionPlan;
}

async function fetchBillingSummaryForBusiness(
  businessId: string
): Promise<BusinessBillingSummaryPayload | null> {
  const { data: subRow, error } = await supabaseAdmin
    .from('business_subscriptions')
    .select(
      'status, trial_ends_at, current_period_ends_at, subscription_plans(id, code, name, max_warehouses, max_employees, price_inr_monthly, is_active)'
    )
    .eq('business_id', businessId)
    .maybeSingle();

  if (error) {
    return null;
  }

  if (!subRow) {
    return {
      assigned: false,
      status: null,
      planCode: null,
      planName: null,
      priceInrMonthly: null,
      trialEndsAt: null,
      currentPeriodEndsAt: null,
    };
  }

  const plan = unwrapJoinedPlan((subRow as { subscription_plans?: unknown }).subscription_plans);
  return {
    assigned: true,
    status: (subRow.status as BusinessBillingSummaryPayload['status']) ?? null,
    planCode: plan?.code ?? null,
    planName: plan?.name ?? null,
    priceInrMonthly:
      plan?.price_inr_monthly !== undefined && plan?.price_inr_monthly !== null
        ? Number(plan.price_inr_monthly)
        : null,
    trialEndsAt: subRow.trial_ends_at ?? null,
    currentPeriodEndsAt: subRow.current_period_ends_at ?? null,
  };
}

/**
 * Helper to fetch the current user's active business membership and business info
 */
async function fetchCurrentBusiness(req: Request, res: Response): Promise<void> {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication token missing.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  const userClient = createUserSupabaseClient(token);

  try {
    const platformAdmin =
      req.platformAdmin ?? (await fetchActivePlatformAdmin(userId).catch(() => null));
    const platformAdminPayload = platformAdmin
      ? { role: platformAdmin.role, fullName: platformAdmin.fullName, email: platformAdmin.email }
      : null;

    if (req.isSupportInspection && req.supportBusinessId) {
      const { data: supportBiz, error: supportBizErr } = await supabaseAdmin
        .from('businesses')
        .select('id, name, business_type, default_language, account_status, status_reason')
        .eq('id', req.supportBusinessId)
        .maybeSingle();

      if (supportBizErr || !supportBiz) {
        res.status(404).json({
          success: false,
          error: { message: 'Consented business workspace not found.', code: 'NOT_FOUND' },
        });
        return;
      }

      const billingSummary = await fetchBillingSummaryForBusiness(supportBiz.id);

      res.status(200).json({
        success: true,
        data: {
          hasBusiness: true,
          isSupportInspection: true,
          supportInspection: {
            grantId: req.supportConsentGrantId ?? null,
            businessId: supportBiz.id,
            businessName: supportBiz.name,
            expiresAt: req.supportConsentExpiresAt ?? null,
          },
          platformAdmin: platformAdminPayload,
          activeSupportConsent: null,
          billingSummary,
          business: {
            id: supportBiz.id,
            name: supportBiz.name,
            businessType: supportBiz.business_type,
            defaultLanguage: supportBiz.default_language,
            role: 'OWNER',
            employeeCode: null,
            accountStatus: supportBiz.account_status ?? 'ACTIVE',
            statusReason: supportBiz.status_reason ?? null,
          },
        },
      });
      return;
    }

    const { data: memberships, error: membershipError } = await userClient
      .from('business_memberships')
      .select('id, business_id, role, status, employee_code, created_at')
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .order('created_at', { ascending: false });

    if (membershipError) {
      console.error('[Business Route] Error fetching memberships:', membershipError);
      res.status(500).json({
        success: false,
        error: {
          message: membershipError.message || 'Failed to fetch business memberships.',
          code: 'FETCH_MEMBERSHIPS_FAILED',
        },
      });
      return;
    }

    if (!memberships || memberships.length === 0) {
      res.status(200).json({
        success: true,
        data: {
          hasBusiness: false,
          business: null,
          platformAdmin: platformAdminPayload,
        },
      });
      return;
    }

    if (memberships.length > 1) {
      res.status(409).json({
        success: false,
        error: {
          message:
            'Multiple active business memberships found. An unambiguous current business cannot be determined.',
          code: 'AMBIGUOUS_BUSINESS_MEMBERSHIP',
        },
      });
      return;
    }

    const activeMembership = memberships[0];
    const { data: business, error: businessError } = await userClient
      .from('businesses')
      .select('id, name, business_type, default_language, account_status, status_reason')
      .eq('id', activeMembership.business_id)
      .maybeSingle();

    if (businessError) {
      console.error('[Business Route] Error fetching business details:', businessError);
      res.status(500).json({
        success: false,
        error: {
          message: businessError.message || 'Failed to fetch business details.',
          code: 'FETCH_BUSINESS_FAILED',
        },
      });
      return;
    }

    if (!business) {
      res.status(200).json({
        success: true,
        data: {
          hasBusiness: false,
          business: null,
          platformAdmin: platformAdminPayload,
        },
      });
      return;
    }

    let activeSupportConsent: {
      id: string;
      reason: string | null;
      expiresAt: string;
      createdAt: string;
    } | null = null;
    let billingSummary: BusinessBillingSummaryPayload | null = null;

    if (isOwnerOrAdminRole(activeMembership.role)) {
      const [globallyEnabled, resolvedBilling] = await Promise.all([
        isSupportConsentGloballyEnabled(supabaseAdmin),
        fetchBillingSummaryForBusiness(business.id),
      ]);
      billingSummary = resolvedBilling;

      if (globallyEnabled) {
        const nowIso = new Date().toISOString();
        const { data: grant } = await supabaseAdmin
          .from('support_inspection_grants')
          .select('id, reason, expires_at, created_at')
          .eq('business_id', business.id)
          .is('revoked_at', null)
          .gt('expires_at', nowIso)
          .order('expires_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (grant) {
          activeSupportConsent = {
            id: grant.id,
            reason: grant.reason ?? null,
            expiresAt: grant.expires_at,
            createdAt: grant.created_at,
          };
        }
      }
    }

    res.status(200).json({
      success: true,
      data: {
        hasBusiness: true,
        isSupportInspection: false,
        platformAdmin: platformAdminPayload,
        activeSupportConsent,
        billingSummary,
        business: {
          id: business.id,
          name: business.name,
          businessType: business.business_type,
          defaultLanguage: business.default_language,
          role: activeMembership.role,
          employeeCode: activeMembership.employee_code ?? null,
          accountStatus: (business as { account_status?: string }).account_status ?? 'ACTIVE',
          statusReason: (business as { status_reason?: string | null }).status_reason ?? null,
        },
      },
    });
  } catch (err) {
    console.error('[Business Route] Unexpected error fetching current business:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error fetching business.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
}

/**
 * GET /api/businesses/billing and GET /api/businesses/current/billing
 * Returns full plan assignment, subscription status, quota usage, and statutory GST payment history
 * for the caller's Owner/Admin business workspace (or active consented support inspection target).
 */
async function fetchBusinessBilling(req: Request, res: Response): Promise<void> {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  let targetBusinessId: string | null = null;
  if (req.isSupportInspection && req.supportBusinessId) {
    targetBusinessId = req.supportBusinessId;
  } else {
    const membership = await resolveCallerActiveMembership(token, userId, res, {
      allowSuspended: true,
    });
    if (!membership) return;

    if (!isOwnerOrAdminRole(membership.role)) {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only Business Owners can view business billing and plan status.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }
    targetBusinessId = membership.businessId;
  }

  try {
    const [bizRes, subRes, quotasRes, whCountRes, empCountRes, invoicesRes] = await Promise.all([
      supabaseAdmin
        .from('businesses')
        .select('id, name, account_status, status_reason')
        .eq('id', targetBusinessId)
        .maybeSingle(),
      supabaseAdmin
        .from('business_subscriptions')
        .select(
          'business_id, plan_id, status, trial_ends_at, current_period_ends_at, updated_at, subscription_plans(id, code, name, max_warehouses, max_employees, price_inr_monthly, is_active)'
        )
        .eq('business_id', targetBusinessId)
        .maybeSingle(),
      supabaseAdmin
        .from('business_quotas')
        .select('max_warehouses, max_employees, max_daily_submissions')
        .eq('business_id', targetBusinessId)
        .maybeSingle(),
      supabaseAdmin
        .from('warehouses')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', targetBusinessId),
      supabaseAdmin
        .from('business_memberships')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', targetBusinessId)
        .eq('role', 'EMPLOYEE')
        .eq('status', 'ACTIVE'),
      supabaseAdmin
        .from('gst_payment_ledger')
        .select(
          'id, invoice_number, billing_legal_name, gstin, amount_inr, gst_amount_inr, payment_mode, reference_id, paid_at, period_start, period_end, retain_until'
        )
        .eq('business_id_ref', targetBusinessId)
        .order('paid_at', { ascending: false })
        .limit(25),
    ]);

    if (bizRes.error || !bizRes.data) {
      res.status(404).json({
        success: false,
        error: { message: 'Business not found.', code: 'NOT_FOUND' },
      });
      return;
    }

    const plan = subRes.data
      ? unwrapJoinedPlan((subRes.data as { subscription_plans?: unknown }).subscription_plans)
      : null;

    const quotas = quotasRes.data as {
      max_warehouses: number | null;
      max_employees: number | null;
      max_daily_submissions: number | null;
    } | null;

    const maxWarehouses = quotas?.max_warehouses ?? plan?.max_warehouses ?? null;
    const maxEmployees = quotas?.max_employees ?? plan?.max_employees ?? null;
    const maxDailySubmissions = quotas?.max_daily_submissions ?? null;

    const invoices = (invoicesRes.data || []).map((inv) => {
      const amountInr = Number(inv.amount_inr || 0);
      const gstAmountInr = Number(inv.gst_amount_inr || 0);
      return {
        id: inv.id as string,
        invoiceNumber: inv.invoice_number as string,
        billingLegalName: inv.billing_legal_name as string,
        gstin: (inv.gstin as string | null) ?? null,
        amountInr,
        gstAmountInr,
        totalAmountInr: Math.round((amountInr + gstAmountInr) * 100) / 100,
        paymentMode: inv.payment_mode as string,
        referenceId: (inv.reference_id as string | null) ?? null,
        paidAt: inv.paid_at as string,
        periodStart: inv.period_start as string,
        periodEnd: inv.period_end as string,
        retainUntil: inv.retain_until as string,
      };
    });

    res.status(200).json({
      success: true,
      data: {
        business: {
          id: bizRes.data.id,
          name: bizRes.data.name,
          accountStatus: bizRes.data.account_status ?? 'ACTIVE',
          statusReason: bizRes.data.status_reason ?? null,
        },
        subscription: {
          assigned: Boolean(subRes.data),
          status: (subRes.data?.status as BusinessBillingSummaryPayload['status']) ?? null,
          trialEndsAt: subRes.data?.trial_ends_at ?? null,
          currentPeriodEndsAt: subRes.data?.current_period_ends_at ?? null,
          updatedAt: subRes.data?.updated_at ?? null,
          plan: plan
            ? {
                id: plan.id,
                code: plan.code,
                name: plan.name,
                priceInrMonthly: Number(plan.price_inr_monthly ?? 0),
                maxWarehouses: plan.max_warehouses ?? null,
                maxEmployees: plan.max_employees ?? null,
                isActive: Boolean(plan.is_active),
              }
            : null,
        },
        limits: {
          maxWarehouses,
          maxEmployees,
          maxDailySubmissions,
        },
        usage: {
          warehouses: whCountRes.count ?? 0,
          employees: empCountRes.count ?? 0,
        },
        invoices,
      },
    });
  } catch (err) {
    console.error('[Business Route] Unexpected error fetching business billing:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error fetching billing status.',
        code: 'BILLING_FETCH_FAILED',
      },
    });
  }
}

/**
 * GET /api/businesses/current and GET /api/businesses/me
 * Retrieves the authenticated user's current business and active membership role
 */
businessRouter.get('/current', requireAuth, fetchCurrentBusiness);
businessRouter.get('/me', requireAuth, fetchCurrentBusiness);
businessRouter.get('/billing', requireAuth, fetchBusinessBilling);
businessRouter.get('/current/billing', requireAuth, fetchBusinessBilling);
businessRouter.get('/', requireAuth, fetchCurrentBusiness);

