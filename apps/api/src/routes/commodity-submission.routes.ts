import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';
import {
  resolveCallerActiveMembership,
  isOwnerOrAdminRole,
  hasActiveWarehouseAssignment,
} from '../lib/membership.js';

export const commoditySubmissionRouter = Router();

const uuidSchema = z.string().uuid('Invalid submission ID.');

const createSubmissionSchema = z.object({
  warehouseId: z
    .string({ required_error: 'Warehouse ID is required.' })
    .uuid('Invalid warehouse ID.'),
  submittedName: z
    .string({ required_error: 'Commodity name is required.' })
    .trim()
    .min(1, 'Commodity name cannot be empty.')
    .max(100, 'Commodity name must not exceed 100 characters.'),
});

const reviewSubmissionSchema = z
  .object({
    action: z.enum(['MAP_EXISTING', 'CREATE_AND_ASSIGN', 'REJECT'], {
      errorMap: () => ({
        message: 'Invalid action. Must be MAP_EXISTING, CREATE_AND_ASSIGN, or REJECT.',
      }),
    }),
    commodityId: z.string().uuid('Invalid commodity ID.').optional().nullable(),
    newCommodityName: z
      .string()
      .trim()
      .min(1, 'New commodity name cannot be empty.')
      .max(100, 'Commodity name must not exceed 100 characters.')
      .optional()
      .nullable(),
    reviewNote: z
      .string()
      .trim()
      .max(500, 'Review note must not exceed 500 characters.')
      .optional()
      .nullable(),
  })
  .refine(
    (data) => {
      if (data.action === 'MAP_EXISTING') {
        return Boolean(data.commodityId);
      }
      return true;
    },
    {
      message: 'commodityId is required when mapping to an existing commodity.',
      path: ['commodityId'],
    }
  );

interface SubmissionRow {
  id: string;
  business_id: string;
  warehouse_id: string;
  submitted_name: string;
  submitted_by: string;
  status: string;
  resolved_commodity_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

async function enrichSubmissions(businessId: string, rows: SubmissionRow[]) {
  if (rows.length === 0) return [];

  const warehouseIds = Array.from(new Set(rows.map((r) => r.warehouse_id).filter(Boolean)));
  const submitterIds = Array.from(new Set(rows.map((r) => r.submitted_by).filter(Boolean)));
  const resolvedCommodityIds = Array.from(
    new Set(
      rows
        .map((r) => r.resolved_commodity_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const [whRes, profileRes, inviteRes, commRes] = await Promise.all([
    warehouseIds.length > 0
      ? supabaseAdmin
          .from('warehouses')
          .select('id, name, warehouse_code')
          .eq('business_id', businessId)
          .in('id', warehouseIds)
      : Promise.resolve({ data: [] }),
    submitterIds.length > 0
      ? supabaseAdmin.from('user_profiles').select('id, full_name').in('id', submitterIds)
      : Promise.resolve({ data: [] }),
    submitterIds.length > 0
      ? supabaseAdmin
          .from('business_invitations')
          .select('accepted_by, full_name')
          .eq('business_id', businessId)
          .eq('status', 'ACCEPTED')
          .in('accepted_by', submitterIds)
      : Promise.resolve({ data: [] }),
    resolvedCommodityIds.length > 0
      ? supabaseAdmin
          .from('business_commodities')
          .select('id, name')
          .eq('business_id', businessId)
          .in('id', resolvedCommodityIds)
      : Promise.resolve({ data: [] }),
  ]);

  const whMap = new Map((whRes.data || []).map((w) => [w.id, w]));
  const nameMap = new Map<string, string>();
  for (const inv of inviteRes.data || []) {
    if (inv.accepted_by && inv.full_name?.trim()) {
      nameMap.set(inv.accepted_by, inv.full_name.trim());
    }
  }
  for (const p of profileRes.data || []) {
    if (p.id && p.full_name?.trim()) {
      nameMap.set(p.id, p.full_name.trim());
    }
  }
  const commMap = new Map((commRes.data || []).map((c) => [c.id, c.name]));

  return rows.map((r) => {
    const wh = whMap.get(r.warehouse_id);
    return {
      id: r.id,
      businessId: r.business_id,
      warehouseId: r.warehouse_id,
      warehouseName: wh?.name || null,
      warehouseCode: wh?.warehouse_code || null,
      submittedName: r.submitted_name,
      submittedBy: r.submitted_by,
      submittedByName: nameMap.get(r.submitted_by) || null,
      status: r.status,
      resolvedCommodityId: r.resolved_commodity_id,
      resolvedCommodityName: r.resolved_commodity_id
        ? commMap.get(r.resolved_commodity_id) || null
        : null,
      reviewedBy: r.reviewed_by,
      reviewedAt: r.reviewed_at,
      reviewNote: r.review_note,
      createdAt: r.created_at,
    };
  });
}

/**
 * POST /api/commodity-submissions
 * Submits an unregistered commodity name for an accessible warehouse.
 * Employees may only submit for warehouses they are actively assigned to.
 */
commoditySubmissionRouter.post(
  '/',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
    const token = req.token;
    const userId = req.user?.id;
    if (!token || !userId) {
      res.status(401).json({
        success: false,
        error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
      });
      return;
    }

    const parsed = createSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(400).json({
        success: false,
        error: {
          message: issue?.message || 'Invalid submission payload.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.format(),
        },
      });
      return;
    }

    const { warehouseId, submittedName } = parsed.data;

    try {
      const membership = await resolveCallerActiveMembership(token, userId, res);
      if (!membership) return;

      const userClient = createUserSupabaseClient(token);
      const isOwnerOrAdmin = isOwnerOrAdminRole(membership.role);

      // Verify warehouse belongs to caller's business and is ACTIVE
      const { data: warehouseRow } = await userClient
        .from('warehouses')
        .select('id, status')
        .eq('id', warehouseId)
        .eq('business_id', membership.businessId)
        .maybeSingle();

      if (!warehouseRow) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Warehouse not found in your business or access denied.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      if ((warehouseRow.status || '').toUpperCase() !== 'ACTIVE') {
        res.status(400).json({
          success: false,
          error: {
            message: 'Cannot submit commodities for an inactive warehouse.',
            code: 'INACTIVE_WAREHOUSE',
          },
        });
        return;
      }

      if (!isOwnerOrAdmin) {
        const { assigned, error: assignErr } = await hasActiveWarehouseAssignment(
          token,
          userId,
          warehouseId
        );
        if (assignErr) {
          res.status(500).json({
            success: false,
            error: { message: assignErr, code: 'ASSIGNMENT_CHECK_FAILED' },
          });
          return;
        }
        if (!assigned) {
          res.status(403).json({
            success: false,
            error: {
              message: 'You are not assigned to this warehouse.',
              code: 'WAREHOUSE_NOT_ASSIGNED',
            },
          });
          return;
        }
      }

      const { data: created, error: insertErr } = await supabaseAdmin
        .from('unregistered_commodities')
        .insert({
          business_id: membership.businessId,
          warehouse_id: warehouseId,
          submitted_name: submittedName,
          submitted_by: userId,
          status: 'PENDING',
        })
        .select('*')
        .single();

      if (insertErr || !created) {
        res.status(400).json({
          success: false,
          error: {
            message: insertErr?.message || 'Failed to submit unregistered commodity.',
            code: insertErr?.code || 'SUBMISSION_CREATE_FAILED',
          },
        });
        return;
      }

      const [enriched] = await enrichSubmissions(membership.businessId, [
        created as SubmissionRow,
      ]);

      res.status(201).json({
        success: true,
        data: {
          submission: enriched,
        },
      });
    } catch (err) {
      console.error('[CommoditySubmission Route] Unexpected error creating submission:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error submitting commodity.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

/**
 * GET /api/commodity-submissions/mine
 * Lists the authenticated user's own commodity submissions in their current business.
 */
commoditySubmissionRouter.get(
  '/mine',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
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

      const userClient = createUserSupabaseClient(token);
      const { data, error } = await userClient
        .from('unregistered_commodities')
        .select('*')
        .eq('business_id', membership.businessId)
        .eq('submitted_by', userId)
        .order('created_at', { ascending: false });

      if (error) {
        res.status(error.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: error.message || 'Failed to load your commodity submissions.',
            code: error.code || 'FETCH_SUBMISSIONS_FAILED',
          },
        });
        return;
      }

      const submissions = await enrichSubmissions(
        membership.businessId,
        (data || []) as SubmissionRow[]
      );

      res.status(200).json({
        success: true,
        data: {
          submissions,
        },
      });
    } catch (err) {
      console.error('[CommoditySubmission Route] Unexpected error listing own submissions:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error fetching submissions.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

/**
 * GET /api/commodity-submissions
 * Lists pending (or filtered) unregistered commodity submissions for OWNER/ADMIN review.
 */
commoditySubmissionRouter.get(
  '/',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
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

      if (!isOwnerOrAdminRole(membership.role)) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Only OWNER and ADMIN members can view business commodity submissions.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      const statusFilter =
        typeof req.query.status === 'string' ? req.query.status.toUpperCase() : 'PENDING';
      const warehouseIdFilter =
        typeof req.query.warehouseId === 'string' ? req.query.warehouseId : null;

      if (warehouseIdFilter && !uuidSchema.safeParse(warehouseIdFilter).success) {
        res.status(400).json({
          success: false,
          error: { message: 'Invalid warehouseId query parameter.', code: 'VALIDATION_ERROR' },
        });
        return;
      }

      const userClient = createUserSupabaseClient(token);
      let query = userClient
        .from('unregistered_commodities')
        .select('*')
        .eq('business_id', membership.businessId)
        .order('created_at', { ascending: false });

      if (statusFilter !== 'ALL') {
        if (!['PENDING', 'MAPPED', 'REJECTED'].includes(statusFilter)) {
          res.status(400).json({
            success: false,
            error: {
              message: 'Invalid status filter. Must be PENDING, MAPPED, REJECTED, or ALL.',
              code: 'VALIDATION_ERROR',
            },
          });
          return;
        }
        query = query.eq('status', statusFilter);
      }

      if (warehouseIdFilter) {
        query = query.eq('warehouse_id', warehouseIdFilter);
      }

      const { data, error } = await query;

      if (error) {
        res.status(error.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: error.message || 'Failed to fetch commodity submissions.',
            code: error.code || 'FETCH_SUBMISSIONS_FAILED',
          },
        });
        return;
      }

      const submissions = await enrichSubmissions(
        membership.businessId,
        (data || []) as SubmissionRow[]
      );

      res.status(200).json({
        success: true,
        data: {
          submissions,
        },
      });
    } catch (err) {
      console.error('[CommoditySubmission Route] Unexpected error listing submissions:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error fetching submissions.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

/**
 * POST /api/commodity-submissions/:id/review
 * Atomically reviews a pending unregistered commodity submission via PostgreSQL RPC:
 * - MAP_EXISTING: maps to an existing active business commodity and assigns it to the warehouse.
 * - CREATE_AND_ASSIGN: creates a new business commodity and assigns it to the warehouse.
 * - REJECT: rejects the submission with an optional review note.
 * Restricted to OWNER and ADMIN. Prevents duplicate/repeated reviews.
 */
commoditySubmissionRouter.post(
  '/:id/review',
  requireAuth,
  async (req: Request, res: Response): Promise<void> => {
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
        error: { message: 'Invalid submission ID.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const parsed = reviewSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      res.status(400).json({
        success: false,
        error: {
          message: issue?.message || 'Invalid review payload.',
          code: 'VALIDATION_ERROR',
          details: parsed.error.format(),
        },
      });
      return;
    }

    const submissionId = idResult.data;
    const { action, commodityId, newCommodityName, reviewNote } = parsed.data;

    try {
      const membership = await resolveCallerActiveMembership(token, userId, res);
      if (!membership) return;

      if (!isOwnerOrAdminRole(membership.role)) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Only OWNER and ADMIN members can review commodity submissions.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      const { data: updatedRow, error: rpcError } = await supabaseAdmin.rpc(
        'review_unregistered_commodity',
        {
          p_submission_id: submissionId,
          p_business_id: membership.businessId,
          p_reviewer_id: userId,
          p_action: action,
          p_commodity_id: commodityId || null,
          p_new_commodity_name: newCommodityName || null,
          p_review_note: reviewNote || null,
        }
      );

      if (rpcError) {
        console.error('[CommoditySubmission Route] review_unregistered_commodity RPC error:', {
          code: rpcError.code,
          message: rpcError.message,
        });

        if (rpcError.code === 'PGRST202') {
          res.status(503).json({
            success: false,
            error: {
              message:
                'Review RPC is missing from the PostgREST schema cache. Apply 20261208_commodity_review_rpc.sql first.',
              code: 'SCHEMA_CACHE_STALE',
            },
          });
          return;
        }

        if (rpcError.code === 'P0002') {
          res.status(404).json({
            success: false,
            error: {
              message: rpcError.message || 'Commodity submission not found.',
              code: 'NOT_FOUND',
            },
          });
          return;
        }

        if (rpcError.code === '23505') {
          res.status(409).json({
            success: false,
            error: {
              message: rpcError.message || 'Submission already reviewed or duplicate commodity.',
              code: 'CONFLICT',
            },
          });
          return;
        }

        if (rpcError.code === '42501') {
          res.status(403).json({
            success: false,
            error: {
              message: rpcError.message || 'Permission denied reviewing submission.',
              code: 'FORBIDDEN',
            },
          });
          return;
        }

        res.status(400).json({
          success: false,
          error: {
            message: rpcError.message || 'Failed to review commodity submission.',
            code: rpcError.code || 'REVIEW_FAILED',
          },
        });
        return;
      }

      const row = Array.isArray(updatedRow) ? updatedRow[0] : updatedRow;
      const [enriched] = await enrichSubmissions(membership.businessId, [
        row as SubmissionRow,
      ]);

      res.status(200).json({
        success: true,
        data: {
          submission: enriched,
        },
      });
    } catch (err) {
      console.error('[CommoditySubmission Route] Unexpected error reviewing submission:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error reviewing commodity submission.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);
