import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';
import { resolveCallerActiveMembership, isOwnerOrAdminRole } from '../lib/membership.js';

export const commodityRouter = Router();

const uuidSchema = z.string().uuid('Invalid commodity ID.');

const createCommoditySchema = z.object({
  name: z
    .string({ required_error: 'Commodity name is required.' })
    .trim()
    .min(1, 'Commodity name cannot be empty.')
    .max(100, 'Commodity name must not exceed 100 characters.'),
});

const updateCommoditySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Commodity name cannot be empty.')
      .max(100, 'Commodity name must not exceed 100 characters.')
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.isActive !== undefined, {
    message: 'At least one field (name or isActive) must be provided.',
  });

interface CommodityRow {
  id: string;
  business_id: string;
  name: string;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function mapCommodity(row: CommodityRow) {
  return {
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    isActive: row.is_active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * GET /api/commodities
 * Lists commodities in the authenticated user's active business.
 * Accessible to OWNER, ADMIN, and EMPLOYEE (read-only).
 * Supports optional ?search=<term> and ?activeOnly=true.
 */
commodityRouter.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  try {
    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const activeOnly = req.query.activeOnly === 'true';

    const userClient = createUserSupabaseClient(token);
    let query = userClient
      .from('business_commodities')
      .select('id, business_id, name, is_active, created_by, created_at, updated_at')
      .eq('business_id', membership.businessId)
      .order('name', { ascending: true });

    if (activeOnly) {
      query = query.eq('is_active', true);
    }

    if (search.length > 0) {
      const escaped = search.replace(/[\\%_]/g, '\\$&');
      query = query.ilike('name', `%${escaped}%`);
    }

    const { data, error } = await query;

    if (error) {
      console.error('[Commodity Route] Error listing commodities:', error);
      res.status(error.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: error.message || 'Failed to fetch commodities.',
          code: error.code || 'FETCH_COMMODITIES_FAILED',
        },
      });
      return;
    }

    const commodities = (data || []).map((r) => mapCommodity(r as CommodityRow));
    res.status(200).json({
      success: true,
      data: {
        commodities,
        role: membership.role,
      },
    });
  } catch (err) {
    console.error('[Commodity Route] Unexpected error listing commodities:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching commodities.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * POST /api/commodities
 * Creates a new commodity in the caller's business catalogue.
 * Restricted to OWNER and ADMIN. Prevents case-insensitive duplicates.
 */
commodityRouter.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  const parsed = createCommoditySchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid commodity payload.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.format(),
      },
    });
    return;
  }

  const { name } = parsed.data;

  try {
    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;

    if (!isOwnerOrAdminRole(membership.role)) {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can create commodities.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    // Check case-insensitive duplicate within the same business
    const { data: existingList, error: dupCheckErr } = await supabaseAdmin
      .from('business_commodities')
      .select('id, name')
      .eq('business_id', membership.businessId);

    if (dupCheckErr) {
      res.status(500).json({
        success: false,
        error: {
          message: dupCheckErr.message || 'Failed to validate commodity uniqueness.',
          code: 'VALIDATION_CHECK_FAILED',
        },
      });
      return;
    }

    const normalizedNew = name.trim().toLowerCase();
    const hasDuplicate = (existingList || []).some(
      (c) => (c.name || '').trim().toLowerCase() === normalizedNew
    );

    if (hasDuplicate) {
      res.status(409).json({
        success: false,
        error: {
          message: 'A commodity with this name already exists in your business catalogue.',
          code: 'DUPLICATE_COMMODITY',
        },
      });
      return;
    }

    const { data: created, error: insertErr } = await supabaseAdmin
      .from('business_commodities')
      .insert({
        business_id: membership.businessId,
        name,
        is_active: true,
        created_by: userId,
      })
      .select('id, business_id, name, is_active, created_by, created_at, updated_at')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        res.status(409).json({
          success: false,
          error: {
            message: 'A commodity with this name already exists in your business catalogue.',
            code: 'DUPLICATE_COMMODITY',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: insertErr.message || 'Failed to create commodity.',
          code: insertErr.code || 'COMMODITY_CREATE_FAILED',
        },
      });
      return;
    }

    res.status(201).json({
      success: true,
      data: {
        commodity: mapCommodity(created as CommodityRow),
      },
    });
  } catch (err) {
    console.error('[Commodity Route] Unexpected error creating commodity:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error creating commodity.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * PATCH /api/commodities/:id
 * Edits commodity name and/or activates/deactivates a commodity.
 * Restricted to OWNER and ADMIN. Never hard-deletes commodities.
 */
commodityRouter.patch('/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    res.status(400).json({
      success: false,
      error: { message: 'Invalid commodity ID.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const parsed = updateCommoditySchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid commodity update payload.',
        code: 'VALIDATION_ERROR',
        details: parsed.error.format(),
      },
    });
    return;
  }

  const commodityId = idResult.data;
  const { name, isActive } = parsed.data;

  try {
    const membership = await resolveCallerActiveMembership(token, userId, res);
    if (!membership) return;

    if (!isOwnerOrAdminRole(membership.role)) {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can update commodities.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    // Verify commodity belongs to the caller's business
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('business_commodities')
      .select('id, business_id, name, is_active')
      .eq('id', commodityId)
      .eq('business_id', membership.businessId)
      .maybeSingle();

    if (fetchErr) {
      res.status(500).json({
        success: false,
        error: {
          message: fetchErr.message || 'Failed to look up commodity.',
          code: 'COMMODITY_LOOKUP_FAILED',
        },
      });
      return;
    }

    if (!existing) {
      res.status(404).json({
        success: false,
        error: {
          message: 'Commodity not found in your business.',
          code: 'NOT_FOUND',
        },
      });
      return;
    }

    if (name !== undefined) {
      const { data: allRows } = await supabaseAdmin
        .from('business_commodities')
        .select('id, name')
        .eq('business_id', membership.businessId)
        .neq('id', commodityId);

      const normalizedTarget = name.trim().toLowerCase();
      const duplicate = (allRows || []).some(
        (c) => (c.name || '').trim().toLowerCase() === normalizedTarget
      );

      if (duplicate) {
        res.status(409).json({
          success: false,
          error: {
            message: 'Another commodity with this name already exists in your business catalogue.',
            code: 'DUPLICATE_COMMODITY',
          },
        });
        return;
      }
    }

    const updateFields: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (name !== undefined) updateFields.name = name;
    if (isActive !== undefined) updateFields.is_active = isActive;

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('business_commodities')
      .update(updateFields)
      .eq('id', commodityId)
      .eq('business_id', membership.businessId)
      .select('id, business_id, name, is_active, created_by, created_at, updated_at')
      .single();

    if (updateErr) {
      if (updateErr.code === '23505') {
        res.status(409).json({
          success: false,
          error: {
            message: 'Another commodity with this name already exists in your business catalogue.',
            code: 'DUPLICATE_COMMODITY',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: updateErr.message || 'Failed to update commodity.',
          code: updateErr.code || 'COMMODITY_UPDATE_FAILED',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        commodity: mapCommodity(updated as CommodityRow),
      },
    });
  } catch (err) {
    console.error('[Commodity Route] Unexpected error updating commodity:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error updating commodity.', code: 'INTERNAL_ERROR' },
    });
  }
});
