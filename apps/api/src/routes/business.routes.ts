import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { fetchActivePlatformAdmin } from '../middleware/platform-admin.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';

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

    const platformAdmin = await fetchActivePlatformAdmin(userId).catch(() => null);
    const platformAdminPayload = platformAdmin
      ? { role: platformAdmin.role, fullName: platformAdmin.fullName, email: platformAdmin.email }
      : null;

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

    res.status(200).json({
      success: true,
      data: {
        hasBusiness: true,
        platformAdmin: platformAdminPayload,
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
 * GET /api/businesses/current and GET /api/businesses/me
 * Retrieves the authenticated user's current business and active membership role
 */
businessRouter.get('/current', requireAuth, fetchCurrentBusiness);
businessRouter.get('/me', requireAuth, fetchCurrentBusiness);
businessRouter.get('/', requireAuth, fetchCurrentBusiness);

