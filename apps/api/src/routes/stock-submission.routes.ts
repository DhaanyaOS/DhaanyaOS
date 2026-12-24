import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';
import {
  ActiveCallerMembership,
  isOwnerOrAdminRole,
  resolveCallerActiveMembership,
} from '../lib/membership.js';
import {
  approveStockSubmissionBodySchema,
  ownerEditStockSubmissionBodySchema,
} from '../lib/stock-validation.js';

export const stockSubmissionRouter = Router();

const uuidSchema = z.string().uuid('Invalid submission ID.');
const submissionStatusSchema = z.enum([
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'WITHDRAWN',
  'ALL',
]);
const transactionTypeSchema = z.enum(['INWARD', 'OUTWARD']);
const listQuerySchema = z.object({
  status: submissionStatusSchema.optional(),
  warehouseId: z.string().uuid('Invalid warehouse ID.').optional(),
  transactionType: transactionTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
const mineQuerySchema = z.object({
  status: submissionStatusSchema.optional(),
  warehouseId: z.string().uuid('Invalid warehouse ID.').optional(),
  transactionType: transactionTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
const rejectBodySchema = z.object({
  reason: z.string().trim().min(1, 'A nonblank rejection reason is required.'),
}).strict();

interface RouteContext {
  token: string;
  userId: string;
  membership: ActiveCallerMembership;
}

function sendValidationError(res: Response, message: string): void {
  res.status(400).json({
    success: false,
    error: { message, code: 'VALIDATION_ERROR' },
  });
}

async function getRouteContext(req: Request, res: Response): Promise<RouteContext | null> {
  const token = req.token;
  const userId = req.user?.id;
  if (!token || !userId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return null;
  }

  const membership = await resolveCallerActiveMembership(token, userId, res);
  if (!membership) return null;

  return { token, userId, membership };
}

function requireOwnerOrAdmin(membership: ActiveCallerMembership, res: Response): boolean {
  if (isOwnerOrAdminRole(membership.role)) return true;
  res.status(403).json({
    success: false,
    error: { message: 'Only OWNER and ADMIN members can review stock submissions.', code: 'FORBIDDEN' },
  });
  return false;
}

function sendReadError(res: Response, message: string, error: { code?: string; message?: string }): void {
  const status = error.code === '42501' ? 403 : 500;
  res.status(status).json({
    success: false,
    error: {
      message: error.message || message,
      code: error.code || 'STOCK_SUBMISSION_READ_FAILED',
    },
  });
}

function sendRpcError(res: Response, action: string, error: { code?: string; message?: string }): void {
  const code = error.code || 'STOCK_REVIEW_FAILED';
  if (code === 'PGRST202') {
    res.status(503).json({
      success: false,
      error: { message: 'Stock review RPC is missing from the PostgREST schema cache.', code: 'SCHEMA_CACHE_STALE' },
    });
    return;
  }

  const status = code === 'P0002'
    ? 404
    : code === '42501'
      ? 403
      : ['P0409', '55000', '23505', 'P0422', '40001'].includes(code)
        ? 409
        : code === '22023'
          ? 400
          : 500;
  res.status(status).json({
    success: false,
    error: { message: error.message || `Failed to ${action} stock submission.`, code },
  });
}

/**
 * GET /api/stock-submissions
 * Lists submissions in the caller's active business for OWNER/ADMIN reviewers.
 */
stockSubmissionRouter.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context || !requireOwnerOrAdmin(context.membership, res)) return;

    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error.issues[0]?.message || 'Invalid stock submission filters.');
      return;
    }

    const { status = 'PENDING_APPROVAL', warehouseId, transactionType, limit, offset } = parsed.data;
    const userClient = createUserSupabaseClient(context.token);
    let query = userClient
      .from('stock_transaction_submissions')
      .select('*', { count: 'exact' })
      .eq('business_id', context.membership.businessId)
      .order('submitted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status !== 'ALL') query = query.eq('status', status);
    if (warehouseId) query = query.eq('warehouse_id', warehouseId);
    if (transactionType) query = query.eq('transaction_type', transactionType);

    const { data, error, count } = await query;
    if (error) {
      sendReadError(res, 'Failed to fetch stock submissions.', error);
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        submissions: data || [],
        pagination: { limit, offset, total: count || 0 },
      },
    });
  } catch (err) {
    console.error('[StockSubmission Route] Unexpected error listing submissions:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching stock submissions.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * GET /api/stock-submissions/mine
 * Lists only the authenticated EMPLOYEE's submissions in the active business.
 */
stockSubmissionRouter.get('/mine', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;
    if (context.membership.role.toUpperCase() !== 'EMPLOYEE') {
      res.status(403).json({
        success: false,
        error: { message: 'Only EMPLOYEE members can list their own stock submissions.', code: 'FORBIDDEN' },
      });
      return;
    }

    const parsed = mineQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error.issues[0]?.message || 'Invalid stock submission filters.');
      return;
    }

    const { status = 'ALL', warehouseId, transactionType, limit, offset } = parsed.data;
    const userClient = createUserSupabaseClient(context.token);
    let query = userClient
      .from('stock_transaction_submissions')
      .select('*', { count: 'exact' })
      .eq('business_id', context.membership.businessId)
      .eq('submitted_by', context.userId)
      .order('submitted_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status !== 'ALL') query = query.eq('status', status);
    if (warehouseId) query = query.eq('warehouse_id', warehouseId);
    if (transactionType) query = query.eq('transaction_type', transactionType);

    const { data, error, count } = await query;
    if (error) {
      sendReadError(res, 'Failed to fetch your stock submissions.', error);
      return;
    }

    const submissions = data || [];
    const submissionIds = submissions.map((s) => s.id).filter(Boolean);
    const itemsBySubmission = new Map<string, Array<Record<string, unknown>>>();

    if (submissionIds.length > 0) {
      const { data: itemRows } = await userClient
        .from('stock_transaction_submission_items')
        .select('*')
        .eq('business_id', context.membership.businessId)
        .in('submission_id', submissionIds)
        .order('line_order', { ascending: true });

      for (const item of itemRows || []) {
        const list = itemsBySubmission.get(item.submission_id) || [];
        list.push(item);
        itemsBySubmission.set(item.submission_id, list);
      }
    }

    const enrichedSubmissions = submissions.map((s) => ({
      ...s,
      items: itemsBySubmission.get(s.id) || [],
    }));

    res.status(200).json({
      success: true,
      data: {
        submissions: enrichedSubmissions,
        pagination: { limit, offset, total: count || 0 },
      },
    });
  } catch (err) {
    console.error('[StockSubmission Route] Unexpected error listing own submissions:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching your stock submissions.', code: 'INTERNAL_ERROR' },
    });
  }
});

async function getVisibleSubmission(
  userClient: ReturnType<typeof createUserSupabaseClient>,
  businessId: string,
  userId: string,
  role: string,
  submissionId: string
) {
  let query = userClient
    .from('stock_transaction_submissions')
    .select('*')
    .eq('business_id', businessId)
    .eq('id', submissionId);

  if (role.toUpperCase() === 'EMPLOYEE') query = query.eq('submitted_by', userId);
  else if (!isOwnerOrAdminRole(role)) return { submission: null, error: null };

  const { data, error } = await query.maybeSingle();
  return { submission: data, error };
}

/** Returns submission header and ordered item rows. */
stockSubmissionRouter.get('/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;

    const idResult = uuidSchema.safeParse(req.params.id);
    if (!idResult.success) {
      sendValidationError(res, 'Invalid submission ID.');
      return;
    }

    const userClient = createUserSupabaseClient(context.token);
    const { submission, error: submissionError } = await getVisibleSubmission(
      userClient,
      context.membership.businessId,
      context.userId,
      context.membership.role,
      idResult.data
    );
    if (submissionError) {
      sendReadError(res, 'Failed to fetch stock submission.', submissionError);
      return;
    }
    if (!submission) {
      res.status(404).json({ success: false, error: { message: 'Stock submission not found.', code: 'NOT_FOUND' } });
      return;
    }

    const { data: items, error: itemsError } = await userClient
      .from('stock_transaction_submission_items')
      .select('*')
      .eq('business_id', context.membership.businessId)
      .eq('submission_id', idResult.data)
      .order('line_order', { ascending: true });
    if (itemsError) {
      sendReadError(res, 'Failed to fetch stock submission items.', itemsError);
      return;
    }

    res.status(200).json({ success: true, data: { submission, items: items || [] } });
  } catch (err) {
    console.error('[StockSubmission Route] Unexpected error fetching submission:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching stock submission.', code: 'INTERNAL_ERROR' },
    });
  }
});

/** Returns append-only review history in creation order. */
stockSubmissionRouter.get('/:id/reviews', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const context = await getRouteContext(req, res);
    if (!context) return;

    const idResult = uuidSchema.safeParse(req.params.id);
    if (!idResult.success) {
      sendValidationError(res, 'Invalid submission ID.');
      return;
    }

    const userClient = createUserSupabaseClient(context.token);
    const { submission, error: submissionError } = await getVisibleSubmission(
      userClient,
      context.membership.businessId,
      context.userId,
      context.membership.role,
      idResult.data
    );
    if (submissionError) {
      sendReadError(res, 'Failed to fetch stock submission.', submissionError);
      return;
    }
    if (!submission) {
      res.status(404).json({ success: false, error: { message: 'Stock submission not found.', code: 'NOT_FOUND' } });
      return;
    }

    const { data: reviews, error } = await userClient
      .from('stock_transaction_reviews')
      .select('*')
      .eq('business_id', context.membership.businessId)
      .eq('submission_id', idResult.data)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (error) {
      sendReadError(res, 'Failed to fetch stock review history.', error);
      return;
    }

    res.status(200).json({ success: true, data: { submissionId: idResult.data, reviews: reviews || [] } });
  } catch (err) {
    console.error('[StockSubmission Route] Unexpected error fetching review history:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching stock review history.', code: 'INTERNAL_ERROR' },
    });
  }
});

async function runReviewRpc(
  req: Request,
  res: Response,
  rpcName:
    | 'approve_stock_transaction_submission'
    | 'reject_stock_transaction_submission'
    | 'restore_stock_transaction_submission'
    | 'owner_edit_stock_transaction_submission',
  action: string,
  args: Record<string, unknown>
): Promise<void> {
  try {
    const context = await getRouteContext(req, res);
    if (!context || !requireOwnerOrAdmin(context.membership, res)) return;

    const userClient = createUserSupabaseClient(context.token);
    const { data, error } = await userClient.rpc(rpcName, args);
    if (error) {
      sendRpcError(res, action, error);
      return;
    }

    res.status(200).json({ success: true, data });
  } catch (err) {
    console.error(`[StockSubmission Route] Unexpected error attempting to ${action}:`, err);
    res.status(500).json({
      success: false,
      error: { message: `Internal server error attempting to ${action} stock submission.`, code: 'INTERNAL_ERROR' },
    });
  }
}

stockSubmissionRouter.post('/:id/approve', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    sendValidationError(res, 'Invalid submission ID.');
    return;
  }
  const bodyResult = approveStockSubmissionBodySchema.safeParse(req.body ?? {});
  if (!bodyResult.success) {
    sendValidationError(res, bodyResult.error.issues[0]?.message || 'Invalid approval price overrides.');
    return;
  }
  const priceOverrides = bodyResult.data.priceOverrides;
  const remark = bodyResult.data.remark ?? null;
  await runReviewRpc(
    req,
    res,
    'approve_stock_transaction_submission',
    'approve',
    {
      p_submission_id: idResult.data,
      p_price_overrides: priceOverrides
        ? priceOverrides.map((override) => ({
          submission_item_id: override.submissionItemId,
          price_per_unit: override.pricePerUnit,
          price_unit: override.priceUnit,
          ...(override.actualWeight !== undefined || override.actualWeightUnit !== undefined
            ? {
                actual_weight: override.actualWeight ?? null,
                actual_weight_unit: override.actualWeightUnit ?? null,
              }
            : {}),
        }))
        : null,
      p_remark: remark,
    }
  );
});

stockSubmissionRouter.put('/:id/owner-edit', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    sendValidationError(res, 'Invalid submission ID.');
    return;
  }
  const parsed = ownerEditStockSubmissionBodySchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error.issues[0]?.message || 'Invalid stock submission edit payload.');
    return;
  }

  const payload = parsed.data;
  await runReviewRpc(
    req,
    res,
    'owner_edit_stock_transaction_submission',
    'owner-edit',
    {
      p_submission_id: idResult.data,
      p_expected_updated_at: payload.expectedUpdatedAt,
      p_warehouse_id: payload.warehouseId,
      p_transaction_type: payload.transactionType,
      p_items: payload.items.map((item) => ({
        commodity_id: item.commodityId,
        entered_quantity: item.enteredQuantity,
        entered_unit: item.enteredUnit,
        bag_weight_kg: item.enteredUnit === 'BAG' ? item.bagWeightKg : null,
        actual_weight: item.actualWeight ?? null,
        actual_weight_unit: item.actualWeight ? item.actualWeightUnit ?? null : null,
        price_per_unit: item.pricePerUnit ?? null,
        price_unit: item.pricePerUnit ? item.priceUnit ?? null : null,
        source_unregistered_submission_id: item.sourceUnregisteredSubmissionId ?? null,
      })),
      p_reference_number: payload.referenceNumber ?? null,
      p_notes: payload.notes ?? null,
      p_vehicle_number: payload.vehicleNumber ?? null,
      p_sender_name: payload.senderName ?? null,
      p_sender_city: payload.senderCity ?? null,
      p_receiver_name: payload.receiverName ?? null,
      p_receiver_city: payload.receiverCity ?? null,
      p_remark: payload.remark ?? null,
    }
  );
});

stockSubmissionRouter.post('/:id/reject', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    sendValidationError(res, 'Invalid submission ID.');
    return;
  }
  const parsed = rejectBodySchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(res, parsed.error.issues[0]?.message || 'Invalid rejection reason.');
    return;
  }
  await runReviewRpc(
    req,
    res,
    'reject_stock_transaction_submission',
    'reject',
    { p_submission_id: idResult.data, p_reason: parsed.data.reason }
  );
});

stockSubmissionRouter.post('/:id/restore', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    sendValidationError(res, 'Invalid submission ID.');
    return;
  }
  await runReviewRpc(
    req,
    res,
    'restore_stock_transaction_submission',
    'restore',
    { p_submission_id: idResult.data }
  );
});
