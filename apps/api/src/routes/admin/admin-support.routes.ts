import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { requirePlatformAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { resolveCallerActiveMembership, isOwnerOrAdminRole } from '../../lib/membership.js';
import { scrubPii } from '../../lib/pii-scrubber.js';
import { extractClientIp, recordPlatformAudit, recordPlatformError } from '../../lib/platform-audit.js';
import { formatIstTimestamp, isSupportConsentGloballyEnabled } from '../../lib/support-context.js';

export const adminSupportRouter = Router();
export const clientSupportRouter = Router();

// ---------------------------------------------------------------------------
// Admin Support Endpoints (/api/admin/support/*)
// ---------------------------------------------------------------------------
adminSupportRouter.use(requirePlatformAdmin);

const updateFeedbackSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
  adminNotes: z.string().trim().max(1500).nullable().optional(),
});

adminSupportRouter.get('/feedback', async (req: Request, res: Response): Promise<void> => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    let query = supabaseAdmin
      .from('client_feedback_reports')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(120);

    if (status && ['OPEN', 'IN_PROGRESS', 'RESOLVED'].includes(status)) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'FEEDBACK_LOAD_FAILED' } });
      return;
    }

    const bizIds = Array.from(
      new Set((data || []).map((f) => f.business_id).filter((id): id is string => Boolean(id)))
    );
    const bizMap = new Map<string, string>();
    if (bizIds.length > 0) {
      const { data: businesses } = await supabaseAdmin.from('businesses').select('id, name').in('id', bizIds);
      for (const b of businesses || []) bizMap.set(b.id, b.name);
    }

    res.status(200).json({
      success: true,
      data: {
        feedback: (data || []).map((row) => ({
          ...row,
          businessName: row.business_id ? bizMap.get(row.business_id) || row.business_id : null,
        })),
      },
    });
  } catch (err) {
    console.error('[Admin Support] Feedback list failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load feedback.', code: 'FEEDBACK_ERROR' } });
  }
});

adminSupportRouter.patch('/feedback/:id', async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const parsed = updateFeedbackSchema.safeParse(req.body);
  if (!parsed.success || !id) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error?.issues[0]?.message || 'Invalid update.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const payload: Record<string, unknown> = {
      status: parsed.data.status,
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.adminNotes !== undefined) {
      payload.admin_notes = parsed.data.adminNotes;
    }

    const { data, error } = await supabaseAdmin
      .from('client_feedback_reports')
      .update(payload)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error || !data) {
      res.status(404).json({ success: false, error: { message: 'Feedback item not found.', code: 'NOT_FOUND' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'FEEDBACK_STATUS_UPDATE',
      targetType: 'FEEDBACK',
      targetId: id,
      targetBusinessId: data.business_id ?? null,
      diffJson: { status: parsed.data.status },
    });

    res.status(200).json({ success: true, data: { feedback: data } });
  } catch (err) {
    console.error('[Admin Support] Feedback update failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to update feedback.', code: 'FEEDBACK_UPDATE_ERROR' } });
  }
});

adminSupportRouter.get('/errors', async (req: Request, res: Response): Promise<void> => {
  try {
    const source = typeof req.query.source === 'string' ? req.query.source.trim().toUpperCase() : '';
    let query = supabaseAdmin
      .from('platform_error_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150);

    if (source && ['API', 'WEB', 'SCHEDULER'].includes(source)) {
      query = query.eq('source', source);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'ERROR_LOGS_FAILED' } });
      return;
    }

    res.status(200).json({ success: true, data: { errors: data || [] } });
  } catch (err) {
    console.error('[Admin Support] Error logs load failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load error logs.', code: 'ERROR_LOGS_ERROR' } });
  }
});

// ---------------------------------------------------------------------------
// Authenticated Client Support Endpoints (/api/support/*)
// ---------------------------------------------------------------------------
const feedbackSubmitSchema = z.object({
  category: z.enum(['BUG', 'FEATURE', 'UX', 'OTHER']).default('BUG'),
  message: z.string().trim().min(3, 'Please describe the issue or feedback.').max(2000),
  route: z.string().trim().max(240).optional(),
  appVersion: z.string().trim().max(40).optional(),
  language: z.string().trim().max(12).optional(),
  theme: z.string().trim().max(16).optional(),
  viewport: z.string().trim().max(40).optional(),
});

const clientErrorSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  route: z.string().trim().max(240).optional(),
  errorCode: z.string().trim().max(80).optional(),
  appVersion: z.string().trim().max(40).optional(),
});

const consentGrantSchema = z.object({
  reason: z.string().trim().max(300).optional(),
  durationHours: z.number().min(0.5).max(24).optional().default(2),
});

clientSupportRouter.post('/feedback', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = feedbackSubmitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid feedback submission.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const userId = req.user!.id;
    const { data: membership } = await supabaseAdmin
      .from('business_memberships')
      .select('business_id, role')
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .maybeSingle();

    const { data, error } = await supabaseAdmin
      .from('client_feedback_reports')
      .insert({
        business_id: membership?.business_id ?? null,
        reporter_user_id: userId,
        reporter_role: membership?.role ?? null,
        category: parsed.data.category,
        message: scrubPii(parsed.data.message, 2000),
        route: parsed.data.route ?? null,
        app_version: parsed.data.appVersion ?? null,
        language: parsed.data.language ?? null,
        theme: parsed.data.theme ?? null,
        viewport: parsed.data.viewport ?? null,
      })
      .select('id, status, created_at')
      .single();

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'FEEDBACK_SAVE_FAILED' } });
      return;
    }

    res.status(201).json({ success: true, data: { feedback: data } });
  } catch (err) {
    console.error('[Client Support] Feedback failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to submit feedback.', code: 'FEEDBACK_ERROR' } });
  }
});

clientSupportRouter.post('/client-error', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const parsed = clientErrorSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: { message: 'Invalid error report.', code: 'VALIDATION_ERROR' } });
    return;
  }

  const userId = req.user!.id;
  const { data: membership } = await supabaseAdmin
    .from('business_memberships')
    .select('business_id')
    .eq('user_id', userId)
    .eq('status', 'ACTIVE')
    .maybeSingle();

  await recordPlatformError({
    source: 'WEB',
    route: parsed.data.route ?? null,
    errorCode: parsed.data.errorCode ?? null,
    message: parsed.data.message,
    businessId: membership?.business_id ?? null,
    appVersion: parsed.data.appVersion ?? null,
  });

  res.status(201).json({ success: true });
});

clientSupportRouter.get('/consent', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const membership = await resolveCallerActiveMembership(req.token!, req.user!.id, res, {
    allowSuspended: true,
  });
  if (!membership) return;

  if (!isOwnerOrAdminRole(membership.role)) {
    res.status(403).json({
      success: false,
      error: { message: 'Only Business Owners can manage support inspection consent.', code: 'FORBIDDEN' },
    });
    return;
  }

  const globallyEnabled = await isSupportConsentGloballyEnabled(supabaseAdmin);
  if (!globallyEnabled) {
    res.status(200).json({ success: true, data: { activeGrant: null, globallyEnabled: false } });
    return;
  }

  const nowIso = new Date().toISOString();
  const { data: grant, error } = await supabaseAdmin
    .from('support_inspection_grants')
    .select('id, reason, expires_at, created_at')
    .eq('business_id', membership.businessId)
    .is('revoked_at', null)
    .gt('expires_at', nowIso)
    .order('expires_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    res.status(500).json({ success: false, error: { message: error.message, code: 'CONSENT_LOAD_FAILED' } });
    return;
  }

  res.status(200).json({ success: true, data: { activeGrant: grant ?? null } });
});

clientSupportRouter.post('/consent', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const membership = await resolveCallerActiveMembership(req.token!, req.user!.id, res, {
    allowSuspended: true,
  });
  if (!membership) return;

  if (!isOwnerOrAdminRole(membership.role)) {
    res.status(403).json({
      success: false,
      error: { message: 'Only Business Owners can grant support inspection consent.', code: 'FORBIDDEN' },
    });
    return;
  }

  const globallyEnabled = await isSupportConsentGloballyEnabled(supabaseAdmin);
  if (!globallyEnabled) {
    res.status(403).json({
      success: false,
      error: {
        message: 'Support inspection consent is disabled globally by platform configuration.',
        code: 'FEATURE_DISABLED',
      },
    });
    return;
  }

  const parsed = consentGrantSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid consent payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const now = Date.now();
  const expiresAt = new Date(now + parsed.data.durationHours * 60 * 60 * 1000).toISOString();

  // Revoke any prior active grants cleanly first
  await supabaseAdmin
    .from('support_inspection_grants')
    .update({ revoked_at: new Date(now).toISOString() })
    .eq('business_id', membership.businessId)
    .is('revoked_at', null);

  const { data: grant, error } = await supabaseAdmin
    .from('support_inspection_grants')
    .insert({
      business_id: membership.businessId,
      granted_by: req.user!.id,
      reason: parsed.data.reason ?? 'Owner requested diagnostic assistance',
      expires_at: expiresAt,
    })
    .select('id, reason, expires_at, created_at')
    .single();

  if (error) {
    res.status(500).json({ success: false, error: { message: error.message, code: 'CONSENT_GRANT_FAILED' } });
    return;
  }

  res.status(201).json({ success: true, data: { activeGrant: grant } });
});

clientSupportRouter.delete('/consent', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const membership = await resolveCallerActiveMembership(req.token!, req.user!.id, res, {
    allowSuspended: true,
  });
  if (!membership) return;

  if (!isOwnerOrAdminRole(membership.role)) {
    res.status(403).json({
      success: false,
      error: { message: 'Only Business Owners can revoke support inspection consent.', code: 'FORBIDDEN' },
    });
    return;
  }

  const globallyEnabled = await isSupportConsentGloballyEnabled(supabaseAdmin);
  if (!globallyEnabled) {
    res.status(200).json({ success: true, data: { activeGrant: null, globallyEnabled: false } });
    return;
  }

  const nowIso = new Date().toISOString();
  const { data: activeGrants } = await supabaseAdmin
    .from('support_inspection_grants')
    .select('id, business_id, expires_at')
    .eq('business_id', membership.businessId)
    .is('revoked_at', null);

  const { error } = await supabaseAdmin
    .from('support_inspection_grants')
    .update({ revoked_at: nowIso })
    .eq('business_id', membership.businessId)
    .is('revoked_at', null);

  if (error) {
    res.status(500).json({ success: false, error: { message: error.message, code: 'CONSENT_REVOKE_FAILED' } });
    return;
  }

  // Record SUPPORT_VIEW_REVOKED boundary in platform_admin_audit_logs for each active grant revoked.
  if (activeGrants && activeGrants.length > 0) {
    const clientIp = extractClientIp(req);
    const timestampIst = formatIstTimestamp(nowIso);
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 300)
        : null;

    // Resolve inspecting operator (latest SUPPORT_VIEW_STARTED) or fallback active SUPER_ADMIN
    const { data: fallbackRootAdmin } = await supabaseAdmin
      .from('platform_admins')
      .select('id, user_id, role')
      .eq('is_active', true)
      .eq('role', 'SUPER_ADMIN')
      .limit(1)
      .maybeSingle();

    for (const grant of activeGrants) {
      const { data: startLog } = await supabaseAdmin
        .from('platform_admin_audit_logs')
        .select('actor_user_id, actor_role, diff_json')
        .eq('action', 'SUPPORT_VIEW_STARTED')
        .eq('target_business_id', membership.businessId)
        .filter('diff_json->>consent_id', 'eq', grant.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const startDiff = (startLog?.diff_json || {}) as Record<string, unknown>;
      const auditActorUserId = startLog?.actor_user_id || fallbackRootAdmin?.user_id || null;
      const auditActorRole = startLog?.actor_role || fallbackRootAdmin?.role || null;
      const inspectingAdminId =
        typeof startDiff.admin_id === 'string' ? startDiff.admin_id : fallbackRootAdmin?.id ?? null;

      if (auditActorUserId && auditActorRole) {
        const { error: auditErr } = await supabaseAdmin.from('platform_admin_audit_logs').insert({
          actor_user_id: auditActorUserId,
          actor_role: auditActorRole,
          action: 'SUPPORT_VIEW_REVOKED',
          target_type: 'BUSINESS',
          target_id: membership.businessId,
          target_business_id: membership.businessId,
          reason: 'Business Owner clicked Revoke Access Now',
          diff_json: {
            admin_id: inspectingAdminId,
            admin_role: auditActorRole,
            business_id: membership.businessId,
            consent_id: grant.id,
            revoked_by_owner_user_id: req.user!.id,
            ip_address: clientIp,
            timestamp_ist: timestampIst,
          },
          ip_address: clientIp,
          user_agent: userAgent,
        });
        if (auditErr) {
          console.warn('[Client Support] Could not log SUPPORT_VIEW_REVOKED audit:', auditErr.message);
        }
      }
    }
  }

  res.status(200).json({ success: true, data: { revoked: true } });
});
