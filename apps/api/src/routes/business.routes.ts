import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';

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

  const { name, businessType, defaultLanguage } = validationResult.data;

  // 2. Create scoped Supabase client with user's access token (so auth.uid() resolves)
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

    if (!memberships || memberships.length === 0) {
      res.status(200).json({
        success: true,
        data: {
          hasBusiness: false,
          business: null,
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
      .select('id, name, business_type, default_language')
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
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        hasBusiness: true,
        business: {
          id: business.id,
          name: business.name,
          businessType: business.business_type,
          defaultLanguage: business.default_language,
          role: activeMembership.role,
          employeeCode: activeMembership.employee_code ?? null,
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

