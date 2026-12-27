import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requirePlatformAdmin, requireSuperAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { recordPlatformAudit } from '../../lib/platform-audit.js';

export const adminSecurityRouter = Router();

adminSecurityRouter.use(requirePlatformAdmin);

const createIncidentSchema = z.object({
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().min(5).max(3000),
  affectedScope: z.enum(['ALL_BUSINESSES', 'SELECTED_BUSINESSES']),
  affectedBusinessIds: z.array(z.string().uuid()).optional().default([]),
  notifyOwners: z.boolean().default(false),
});

const updateIncidentSchema = z.object({
  status: z.enum(['INVESTIGATING', 'NOTIFIED', 'CONTAINED', 'CLOSED']),
  notifyOwners: z.boolean().optional(),
  summary: z.string().trim().min(5).max(3000).optional(),
});

const announcementSchema = z.object({
  titleEn: z.string().trim().min(2).max(160),
  titleHi: z.string().trim().max(160).optional(),
  titleMr: z.string().trim().max(160).optional(),
  bodyEn: z.string().trim().min(3).max(1000),
  bodyHi: z.string().trim().max(1000).optional(),
  bodyMr: z.string().trim().max(1000).optional(),
  tone: z.enum(['INFO', 'WARNING', 'CRITICAL']).default('INFO'),
  targetRoles: z.array(z.enum(['OWNER', 'EMPLOYEE'])).min(1).default(['OWNER', 'EMPLOYEE']),
  isActive: z.boolean().default(true),
  endsAt: z.string().datetime().nullable().optional(),
});

/**
 * GET /api/admin/security/audit-logs
 * SUPER_ADMIN sees full platform logs; PLATFORM_ADMIN sees only their own audit trail.
 */
adminSecurityRouter.get('/audit-logs', async (req: Request, res: Response): Promise<void> => {
  try {
    const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const businessId = typeof req.query.businessId === 'string' ? req.query.businessId.trim() : '';
    const limit = Math.min(300, Math.max(10, Number(req.query.limit || 100)));

    let query = supabaseAdmin
      .from('platform_admin_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (req.platformAdmin!.role !== 'SUPER_ADMIN') {
      query = query.eq('actor_user_id', req.platformAdmin!.userId);
    }
    if (action) {
      query = query.eq('action', action);
    }
    if (businessId) {
      query = query.eq('target_business_id', businessId);
    }

    const { data, error } = await query;
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'AUDIT_LOGS_FAILED' } });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        logs: data || [],
        retentionMinimumDays: 365,
      },
    });
  } catch (err) {
    console.error('[Admin Security] Audit logs failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load audit logs.', code: 'AUDIT_ERROR' } });
  }
});

/**
 * GET / POST / PATCH /api/admin/security/incidents (SUPER_ADMIN only)
 * DPDP Sec 8(6) & Rule 7 72-Hour Security Incident & Breach Notice Workflow.
 */
adminSecurityRouter.get('/incidents', requireSuperAdmin, async (_req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('security_incidents')
      .select('*')
      .order('reported_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'INCIDENTS_FAILED' } });
      return;
    }

    res.status(200).json({ success: true, data: { incidents: data || [] } });
  } catch (err) {
    console.error('[Admin Security] Incidents list failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load incidents.', code: 'INCIDENTS_ERROR' } });
  }
});

adminSecurityRouter.post('/incidents', requireSuperAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = createIncidentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid incident payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  if (
    parsed.data.affectedScope === 'SELECTED_BUSINESSES' &&
    parsed.data.affectedBusinessIds.length === 0
  ) {
    res.status(400).json({
      success: false,
      error: { message: 'Select at least one business when affectedScope is SELECTED_BUSINESSES.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const nowIso = new Date().toISOString();
    const { data: incident, error } = await supabaseAdmin
      .from('security_incidents')
      .insert({
        severity: parsed.data.severity,
        title: parsed.data.title,
        summary: parsed.data.summary,
        affected_scope: parsed.data.affectedScope,
        affected_business_ids: parsed.data.affectedBusinessIds,
        notify_owners: parsed.data.notifyOwners,
        status: parsed.data.notifyOwners ? 'NOTIFIED' : 'INVESTIGATING',
        reported_at: nowIso,
        notified_at: parsed.data.notifyOwners ? nowIso : null,
        created_by: req.platformAdmin!.userId,
      })
      .select('*')
      .single();

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'INCIDENT_CREATE_FAILED' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: parsed.data.notifyOwners ? 'BREACH_NOTICE_DISPATCHED' : 'SECURITY_INCIDENT_LOGGED',
      targetType: 'INCIDENT',
      targetId: incident.id,
      reason: parsed.data.title,
      diffJson: {
        severity: parsed.data.severity,
        affectedScope: parsed.data.affectedScope,
        affectedCount: parsed.data.affectedBusinessIds.length,
        notifyOwners: parsed.data.notifyOwners,
        dpbDueAt: incident.dpb_notification_due_at,
      },
      strict: true,
    });

    res.status(201).json({ success: true, data: { incident } });
  } catch (err) {
    console.error('[Admin Security] Create incident failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to create security incident.', code: 'INCIDENT_ERROR' } });
  }
});

adminSecurityRouter.patch('/incidents/:id', requireSuperAdmin, async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const parsed = updateIncidentSchema.safeParse(req.body);
  if (!parsed.success || !id) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error?.issues[0]?.message || 'Invalid incident update.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const { data: existing } = await supabaseAdmin
      .from('security_incidents')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      res.status(404).json({ success: false, error: { message: 'Incident not found.', code: 'NOT_FOUND' } });
      return;
    }

    const updatePayload: Record<string, unknown> = { status: parsed.data.status };
    if (parsed.data.summary !== undefined) updatePayload.summary = parsed.data.summary;
    if (parsed.data.notifyOwners !== undefined) {
      updatePayload.notify_owners = parsed.data.notifyOwners;
      if (parsed.data.notifyOwners && !existing.notified_at) {
        updatePayload.notified_at = new Date().toISOString();
      }
    }

    const { data: updated, error } = await supabaseAdmin
      .from('security_incidents')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'INCIDENT_UPDATE_FAILED' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'SECURITY_INCIDENT_UPDATE',
      targetType: 'INCIDENT',
      targetId: id,
      diffJson: { beforeStatus: existing.status, afterStatus: updated.status, notifyOwners: updated.notify_owners },
      strict: true,
    });

    res.status(200).json({ success: true, data: { incident: updated } });
  } catch (err) {
    console.error('[Admin Security] Update incident failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to update incident.', code: 'INCIDENT_ERROR' } });
  }
});

/**
 * Announcements & Emergency Session Revocation (SUPER_ADMIN only)
 */
adminSecurityRouter.get('/announcements', requireSuperAdmin, async (_req: Request, res: Response): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from('platform_announcements')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    res.status(500).json({ success: false, error: { message: error.message, code: 'ANNOUNCEMENTS_FAILED' } });
    return;
  }
  res.status(200).json({ success: true, data: { announcements: data || [] } });
});

adminSecurityRouter.post('/announcements', requireSuperAdmin, async (req: Request, res: Response): Promise<void> => {
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid announcement.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const d = parsed.data;
  const { data, error } = await supabaseAdmin
    .from('platform_announcements')
    .insert({
      title_i18n: { en: d.titleEn, hi: d.titleHi || d.titleEn, mr: d.titleMr || d.titleEn },
      body_i18n: { en: d.bodyEn, hi: d.bodyHi || d.bodyEn, mr: d.bodyMr || d.bodyEn },
      tone: d.tone,
      target_roles: d.targetRoles,
      is_active: d.isActive,
      ends_at: d.endsAt ?? null,
      created_by: req.platformAdmin!.userId,
    })
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ success: false, error: { message: error.message, code: 'ANNOUNCEMENT_CREATE_FAILED' } });
    return;
  }

  await recordPlatformAudit(req, {
    action: 'PLATFORM_ANNOUNCEMENT_CREATE',
    targetType: 'ANNOUNCEMENT',
    targetId: data.id,
    diffJson: { titleEn: d.titleEn, tone: d.tone, isActive: d.isActive },
  });

  res.status(201).json({ success: true, data: { announcement: data } });
});

adminSecurityRouter.patch('/announcements/:id', requireSuperAdmin, async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const isActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : null;
  if (!id || isActive === null) {
    res.status(400).json({ success: false, error: { message: 'Valid id and isActive boolean required.', code: 'VALIDATION_ERROR' } });
    return;
  }

  const { data, error } = await supabaseAdmin
    .from('platform_announcements')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error || !data) {
    res.status(404).json({ success: false, error: { message: 'Announcement not found.', code: 'NOT_FOUND' } });
    return;
  }

  res.status(200).json({ success: true, data: { announcement: data } });
});

adminSecurityRouter.post(
  '/revoke-sessions/:userId',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const userId = typeof req.params.userId === 'string' ? req.params.userId : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!userId || reason.length < 3) {
      res.status(400).json({
        success: false,
        error: { message: 'Target userId and audit reason (min 3 chars) required.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const { error } = await supabaseAdmin.auth.admin.signOut(userId, 'global');
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'SESSION_REVOKE_FAILED' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'EMERGENCY_SESSION_REVOKE',
      targetType: 'USER',
      targetId: userId,
      reason,
      strict: true,
    });

    res.status(200).json({ success: true, data: { revokedUserId: userId } });
  }
);
