import { Router, Request, Response } from 'express';
import { z } from 'zod';
import {
  requirePlatformAdmin,
  requireSuperAdmin,
  requireSupportConsent,
} from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { extractClientIp, recordPlatformAudit } from '../../lib/platform-audit.js';
import { formatIstTimestamp, isSupportConsentGloballyEnabled } from '../../lib/support-context.js';

export const adminBusinessesRouter = Router();

adminBusinessesRouter.use(requirePlatformAdmin);

function getParamId(req: Request, key = 'id'): string {
  const val = req.params[key];
  return typeof val === 'string' ? val.trim() : Array.isArray(val) ? String(val[0] || '').trim() : '';
}

const statusUpdateSchema = z.object({
  accountStatus: z.enum(['PENDING', 'TRIAL', 'ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(3, 'A clear reason (at least 3 characters) is required.').max(500),
});

const notesUpdateSchema = z.object({
  internalNotes: z.string().trim().max(2000).nullable().optional(),
  isSandbox: z.boolean().optional(),
});

const transferOwnerSchema = z.object({
  newOwnerUserId: z.string().uuid('Valid target user UUID is required.'),
  reason: z.string().trim().min(5, 'Audit reason is required for ownership transfer.').max(500),
});

const purgeBusinessSchema = z.object({
  confirmBusinessName: z.string().trim().min(1),
  reason: z.string().trim().min(5, 'Audit reason is required before purging workspace.').max(500),
  deleteOrphanAuthUsers: z.boolean().optional().default(true),
});

/**
 * GET /api/admin/businesses
 * Paginated tenant directory with entity metadata & active support-consent flags.
 */
adminBusinessesRouter.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const sandboxOnly = req.query.sandbox === 'true';

    let query = supabaseAdmin
      .from('businesses')
      .select(
        'id, name, business_type, default_language, account_status, status_reason, is_sandbox, internal_notes, last_activity_at, created_at'
      )
      .order('created_at', { ascending: false });

    if (status && ['PENDING', 'TRIAL', 'ACTIVE', 'SUSPENDED'].includes(status)) {
      query = query.eq('account_status', status);
    }
    if (sandboxOnly) {
      query = query.eq('is_sandbox', true);
    }

    const { data: businesses, error } = await query.limit(200);
    if (error) {
      res.status(500).json({
        success: false,
        error: { message: error.message || 'Failed to fetch businesses.', code: 'ADMIN_BUSINESSES_FAILED' },
      });
      return;
    }

    const bizRows = (businesses || []) as Array<{
      id: string;
      name: string;
      business_type: string;
      default_language: string;
      account_status: string;
      status_reason: string | null;
      is_sandbox: boolean;
      internal_notes: string | null;
      last_activity_at: string | null;
      created_at: string;
    }>;

    const bizIds = bizRows.map((b) => b.id);
    if (bizIds.length === 0) {
      res.status(200).json({ success: true, data: { businesses: [], total: 0 } });
      return;
    }

    const nowIso = new Date().toISOString();
    const [membershipsRes, warehousesRes, commoditiesRes, submissionsRes, reportsRes, grantsRes, supportGlobalEnabled] =
      await Promise.all([
        supabaseAdmin
          .from('business_memberships')
          .select('business_id, user_id, role, status')
          .in('business_id', bizIds)
          .eq('status', 'ACTIVE'),
        supabaseAdmin.from('warehouses').select('business_id').in('business_id', bizIds),
        supabaseAdmin.from('business_commodities').select('business_id').in('business_id', bizIds),
        supabaseAdmin
          .from('stock_transaction_submissions')
          .select('business_id')
          .in('business_id', bizIds),
        supabaseAdmin.from('stock_reports').select('business_id').in('business_id', bizIds),
        supabaseAdmin
          .from('support_inspection_grants')
          .select('id, business_id, expires_at')
          .in('business_id', bizIds)
          .is('revoked_at', null)
          .gt('expires_at', nowIso),
        isSupportConsentGloballyEnabled(supabaseAdmin),
      ]);

    const countByBiz = (rows: Array<{ business_id: string }> | null | undefined) => {
      const map = new Map<string, number>();
      for (const r of rows || []) {
        map.set(r.business_id, (map.get(r.business_id) || 0) + 1);
      }
      return map;
    };

    const ownerUserIds = new Set<string>();
    const ownerIdByBiz = new Map<string, string>();
    const employeeCountByBiz = new Map<string, number>();

    for (const m of (membershipsRes.data || []) as Array<{
      business_id: string;
      user_id: string;
      role: string;
    }>) {
      const roleUpper = (m.role || '').toUpperCase();
      if (roleUpper === 'OWNER') {
        ownerIdByBiz.set(m.business_id, m.user_id);
        ownerUserIds.add(m.user_id);
      } else if (roleUpper === 'EMPLOYEE') {
        employeeCountByBiz.set(m.business_id, (employeeCountByBiz.get(m.business_id) || 0) + 1);
      }
    }

    const ownerProfileMap = new Map<string, { fullName: string | null; phone: string | null }>();
    if (ownerUserIds.size > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('id, full_name, phone')
        .in('id', Array.from(ownerUserIds));
      for (const p of (profiles || []) as Array<{
        id: string;
        full_name: string | null;
        phone: string | null;
      }>) {
        ownerProfileMap.set(p.id, { fullName: p.full_name, phone: p.phone });
      }
    }

    const activeGrantByBiz = new Map<string, string>();
    for (const g of (grantsRes.data || []) as Array<{ business_id: string; expires_at: string }>) {
      if (!activeGrantByBiz.has(g.business_id)) {
        activeGrantByBiz.set(g.business_id, g.expires_at);
      }
    }

    const whCounts = countByBiz(warehousesRes.data as Array<{ business_id: string }>);
    const commCounts = countByBiz(commoditiesRes.data as Array<{ business_id: string }>);
    const subCounts = countByBiz(submissionsRes.data as Array<{ business_id: string }>);
    const reportCounts = countByBiz(reportsRes.data as Array<{ business_id: string }>);

    const enriched = bizRows
      .map((biz) => {
        const ownerId = ownerIdByBiz.get(biz.id) || null;
        const ownerProfile = ownerId ? ownerProfileMap.get(ownerId) : undefined;
        return {
          id: biz.id,
          name: biz.name,
          businessType: biz.business_type,
          defaultLanguage: biz.default_language,
          accountStatus: biz.account_status,
          statusReason: biz.status_reason,
          isSandbox: biz.is_sandbox,
          internalNotes: biz.internal_notes,
          lastActivityAt: biz.last_activity_at,
          createdAt: biz.created_at,
          ownerName: ownerProfile?.fullName ?? null,
          ownerPhone: ownerProfile?.phone ?? null,
          counts: {
            warehouses: whCounts.get(biz.id) || 0,
            employees: employeeCountByBiz.get(biz.id) || 0,
            commodities: commCounts.get(biz.id) || 0,
            submissions: subCounts.get(biz.id) || 0,
            reports: reportCounts.get(biz.id) || 0,
          },
          supportConsentExpiresAt: supportGlobalEnabled ? activeGrantByBiz.get(biz.id) ?? null : null,
        };
      })
      .filter((item) => {
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          (item.ownerName || '').toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      });

    res.status(200).json({
      success: true,
      data: {
        businesses: enriched,
        total: enriched.length,
      },
    });
  } catch (err) {
    console.error('[Admin Businesses] List failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to load client businesses.', code: 'ADMIN_BUSINESSES_ERROR' },
    });
  }
});

/**
 * GET /api/admin/businesses/:id
 * Detailed metadata summary card for one business.
 */
adminBusinessesRouter.get('/:id', async (req: Request, res: Response): Promise<void> => {
  const businessId = getParamId(req);
  if (!businessId) {
    res.status(400).json({ success: false, error: { message: 'Business ID required.', code: 'VALIDATION_ERROR' } });
    return;
  }

  try {
    const nowIso = new Date().toISOString();
    const [bizRes, membershipsRes, subRes, flagsRes, quotasRes, grantRes, invitesRes, supportGlobalEnabled] =
      await Promise.all([
        supabaseAdmin.from('businesses').select('*').eq('id', businessId).maybeSingle(),
        supabaseAdmin
          .from('business_memberships')
          .select('id, user_id, role, status, employee_code, created_at')
          .eq('business_id', businessId),
        supabaseAdmin
          .from('business_subscriptions')
          .select('plan_id, status, trial_ends_at, current_period_ends_at, subscription_plans(code, name)')
          .eq('business_id', businessId)
          .maybeSingle(),
        supabaseAdmin.from('business_feature_flags').select('flag_key, enabled').eq('business_id', businessId),
        supabaseAdmin.from('business_quotas').select('*').eq('business_id', businessId).maybeSingle(),
        supabaseAdmin
          .from('support_inspection_grants')
          .select('id, granted_by, reason, expires_at, created_at')
          .eq('business_id', businessId)
          .is('revoked_at', null)
          .gt('expires_at', nowIso)
          .order('expires_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from('business_invitations')
          .select('id, status')
          .eq('business_id', businessId)
          .eq('status', 'PENDING'),
        isSupportConsentGloballyEnabled(supabaseAdmin),
      ]);

    if (bizRes.error || !bizRes.data) {
      res.status(404).json({
        success: false,
        error: { message: 'Business not found.', code: 'NOT_FOUND' },
      });
      return;
    }

    const memberRows = (membershipsRes.data || []) as Array<{
      id: string;
      user_id: string;
      role: string;
      status: string;
      employee_code: string | null;
      created_at: string;
    }>;

    const userIds = memberRows.map((m) => m.user_id);
    const profilesMap = new Map<string, { full_name: string | null; phone: string | null }>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabaseAdmin
        .from('user_profiles')
        .select('id, full_name, phone')
        .in('id', userIds);
      for (const p of (profiles || []) as Array<{ id: string; full_name: string | null; phone: string | null }>) {
        profilesMap.set(p.id, { full_name: p.full_name, phone: p.phone });
      }
    }

    res.status(200).json({
      success: true,
      data: {
        business: bizRes.data,
        members: memberRows.map((m) => ({
          id: m.id,
          userId: m.user_id,
          role: m.role,
          status: m.status,
          employeeCode: m.employee_code,
          createdAt: m.created_at,
          fullName: profilesMap.get(m.user_id)?.full_name ?? null,
          phone: profilesMap.get(m.user_id)?.phone ?? null,
        })),
        pendingInvitesCount: (invitesRes.data || []).length,
        subscription: subRes.data ?? null,
        featureFlags: flagsRes.data || [],
        quotas: quotasRes.data ?? null,
        activeSupportConsent: supportGlobalEnabled ? grantRes.data ?? null : null,
      },
    });
  } catch (err) {
    console.error('[Admin Businesses] Detail failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to load business detail.', code: 'ADMIN_BUSINESS_DETAIL_FAILED' },
    });
  }
});

/**
 * PATCH /api/admin/businesses/:id/status
 * Activate, trial, suspend, or set pending with mandatory reason + immutable audit log.
 */
adminBusinessesRouter.patch('/:id/status', async (req: Request, res: Response): Promise<void> => {
  const businessId = getParamId(req);
  const parsed = statusUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid status update.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('businesses')
      .select('id, account_status, status_reason')
      .eq('id', businessId)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
      return;
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('businesses')
      .update({
        account_status: parsed.data.accountStatus,
        status_reason: parsed.data.reason,
      })
      .eq('id', businessId)
      .select('id, name, account_status, status_reason')
      .single();

    if (updateErr) {
      res.status(500).json({ success: false, error: { message: updateErr.message, code: 'UPDATE_FAILED' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'BUSINESS_STATUS_CHANGE',
      targetType: 'BUSINESS',
      targetId: businessId,
      targetBusinessId: businessId,
      reason: parsed.data.reason,
      diffJson: {
        before: { accountStatus: existing.account_status, reason: existing.status_reason },
        after: { accountStatus: parsed.data.accountStatus, reason: parsed.data.reason },
      },
      strict: true,
    });

    res.status(200).json({ success: true, data: { business: updated } });
  } catch (err) {
    console.error('[Admin Businesses] Status update failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to update business status.', code: 'BUSINESS_STATUS_ERROR' },
    });
  }
});

/**
 * PATCH /api/admin/businesses/:id/notes
 * Updates internal operator notes or sandbox marker.
 */
adminBusinessesRouter.patch('/:id/notes', async (req: Request, res: Response): Promise<void> => {
  const businessId = getParamId(req);
  const parsed = notesUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const updatePayload: Record<string, unknown> = {};
    if (parsed.data.internalNotes !== undefined) {
      updatePayload.internal_notes = parsed.data.internalNotes;
    }
    if (parsed.data.isSandbox !== undefined) {
      updatePayload.is_sandbox = parsed.data.isSandbox;
    }

    const { data: updated, error } = await supabaseAdmin
      .from('businesses')
      .update(updatePayload)
      .eq('id', businessId)
      .select('id, internal_notes, is_sandbox')
      .maybeSingle();

    if (error || !updated) {
      res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'BUSINESS_NOTES_UPDATE',
      targetType: 'BUSINESS',
      targetId: businessId,
      targetBusinessId: businessId,
      diffJson: updatePayload,
    });

    res.status(200).json({ success: true, data: { business: updated } });
  } catch (err) {
    console.error('[Admin Businesses] Notes update failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to update notes.', code: 'BUSINESS_NOTES_ERROR' },
    });
  }
});

/**
 * POST /api/admin/businesses/:id/support-view/start
 * Validates an active Owner consent grant and logs SUPPORT_VIEW_STARTED boundary event.
 */
adminBusinessesRouter.post(
  '/:id/support-view/start',
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    if (!businessId) {
      res.status(400).json({ success: false, error: { message: 'Business ID is required.', code: 'VALIDATION_ERROR' } });
      return;
    }

    try {
      const globallyEnabled = await isSupportConsentGloballyEnabled(supabaseAdmin);
      if (!globallyEnabled) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Owner support inspection is currently disabled by Platform Config.',
            code: 'SUPPORT_CONSENT_REQUIRED',
          },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const [bizRes, grantRes] = await Promise.all([
        supabaseAdmin
          .from('businesses')
          .select('id, name')
          .eq('id', businessId)
          .maybeSingle(),
        supabaseAdmin
          .from('support_inspection_grants')
          .select('id, business_id, expires_at')
          .eq('business_id', businessId)
          .is('revoked_at', null)
          .gt('expires_at', nowIso)
          .order('expires_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (bizRes.error || !bizRes.data) {
        res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
        return;
      }

      if (grantRes.error || !grantRes.data) {
        res.status(403).json({
          success: false,
          error: {
            message: 'An active Business Owner support consent grant is required to launch Read-Only Workspace.',
            code: 'SUPPORT_CONSENT_REQUIRED',
          },
        });
        return;
      }

      const clientIp = extractClientIp(req);
      const timestampIst = formatIstTimestamp(nowIso);

      await recordPlatformAudit(req, {
        action: 'SUPPORT_VIEW_STARTED',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        reason: `Launched Consented Read-Only Workspace for ${bizRes.data.name}`,
        diffJson: {
          admin_id: req.platformAdmin!.id,
          admin_role: req.platformAdmin!.role,
          business_id: businessId,
          consent_id: grantRes.data.id,
          ip_address: clientIp,
          timestamp_ist: timestampIst,
          expires_at: grantRes.data.expires_at,
        },
        strict: true,
      });

      res.status(200).json({
        success: true,
        data: {
          grantId: grantRes.data.id,
          businessId: bizRes.data.id,
          businessName: bizRes.data.name,
          expiresAt: grantRes.data.expires_at,
          startedAt: nowIso,
        },
      });
    } catch (err) {
      console.error('[Admin Businesses] Support view start failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to start consented read-only workspace.', code: 'SUPPORT_VIEW_START_FAILED' },
      });
    }
  }
);

/**
 * POST /api/admin/businesses/:id/support-view/end
 * Logs SUPPORT_VIEW_ENDED boundary event when an operator exits Consented Read-Only Workspace.
 */
adminBusinessesRouter.post(
  '/:id/support-view/end',
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    const consentId =
      typeof req.body?.grantId === 'string' && req.body.grantId.trim()
        ? req.body.grantId.trim()
        : null;
    if (!businessId) {
      res.status(400).json({ success: false, error: { message: 'Business ID is required.', code: 'VALIDATION_ERROR' } });
      return;
    }

    try {
      const globallyEnabled = await isSupportConsentGloballyEnabled(supabaseAdmin);
      if (!globallyEnabled) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Owner support inspection is currently disabled by Platform Config.',
            code: 'SUPPORT_CONSENT_REQUIRED',
          },
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const clientIp = extractClientIp(req);
      const timestampIst = formatIstTimestamp(nowIso);

      await recordPlatformAudit(req, {
        action: 'SUPPORT_VIEW_ENDED',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        reason: 'Operator exited Consented Read-Only Workspace',
        diffJson: {
          admin_id: req.platformAdmin!.id,
          admin_role: req.platformAdmin!.role,
          business_id: businessId,
          consent_id: consentId,
          ip_address: clientIp,
          timestamp_ist: timestampIst,
        },
        strict: true,
      });

      res.status(200).json({ success: true, data: { ended: true } });
    } catch (err) {
      console.error('[Admin Businesses] Support view end failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to record support view exit.', code: 'SUPPORT_VIEW_END_FAILED' },
      });
    }
  }
);

/**
 * GET /api/admin/businesses/:id/support-inspect
 * Strictly Read-Only diagnostic setup inspection unlocked only while an active Owner consent grant exists.
 */
adminBusinessesRouter.get(
  '/:id/support-inspect',
  requireSupportConsent('id'),
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    try {
      const [warehousesRes, commoditiesRes, assignmentsRes, invitesRes, recentSubmissionsRes, reportsRes] =
        await Promise.all([
          supabaseAdmin
            .from('warehouses')
            .select('id, code, name, city, state, status, capacity_kg, created_at')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false }),
          supabaseAdmin
            .from('business_commodities')
            .select('id, name, is_active, created_at')
            .eq('business_id', businessId)
            .order('name', { ascending: true }),
          supabaseAdmin
            .from('business_warehouse_assignments')
            .select('warehouse_id, user_id')
            .eq('business_id', businessId),
          supabaseAdmin
            .from('business_invitations')
            .select('id, status, invited_role, expires_at, created_at')
            .eq('business_id', businessId)
            .order('created_at', { ascending: false })
            .limit(20),
          supabaseAdmin
            .from('stock_transaction_submissions')
            .select('id, warehouse_id, transaction_type, status, transaction_date, submitted_at, edited_by_owner')
            .eq('business_id', businessId)
            .order('submitted_at', { ascending: false })
            .limit(25),
          supabaseAdmin
            .from('stock_reports')
            .select('id, report_type, period_key, period_label, generated_at, trigger_source')
            .eq('business_id', businessId)
            .order('generated_at', { ascending: false })
            .limit(20),
        ]);

      res.status(200).json({
        success: true,
        data: {
          readOnly: true,
          grantId: req.supportConsentGrantId ?? null,
          warehouses: warehousesRes.data || [],
          commodities: commoditiesRes.data || [],
          warehouseAssignments: assignmentsRes.data || [],
          invitations: invitesRes.data || [],
          recentSubmissionsMetadata: recentSubmissionsRes.data || [],
          recentReportsMetadata: reportsRes.data || [],
        },
      });
    } catch (err) {
      console.error('[Admin Businesses] Consented inspect failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to load diagnostic inspection snapshot.', code: 'SUPPORT_INSPECT_FAILED' },
      });
    }
  }
);

/**
 * GET /api/admin/businesses/:id/export-offboarding
 * SUPER_ADMIN only: exports a client's complete workspace archive before DPDP offboarding purge.
 */
adminBusinessesRouter.get(
  '/:id/export-offboarding',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    try {
      const [bizRes, whRes, commRes, memRes, subRes, txRes, ledgerRes, reportsRes] = await Promise.all([
        supabaseAdmin.from('businesses').select('*').eq('id', businessId).maybeSingle(),
        supabaseAdmin.from('warehouses').select('*').eq('business_id', businessId),
        supabaseAdmin.from('business_commodities').select('*').eq('business_id', businessId),
        supabaseAdmin.from('business_memberships').select('*').eq('business_id', businessId),
        supabaseAdmin.from('stock_transaction_submissions').select('*').eq('business_id', businessId),
        supabaseAdmin.from('stock_transactions').select('*').eq('business_id', businessId),
        supabaseAdmin.from('stock_ledger_entries').select('*').eq('business_id', businessId),
        supabaseAdmin
          .from('stock_reports')
          .select('id, report_type, period_key, period_label, generated_at, summary_json')
          .eq('business_id', businessId),
      ]);

      if (bizRes.error || !bizRes.data) {
        res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
        return;
      }

      await recordPlatformAudit(req, {
        action: 'WORKSPACE_OFFBOARDING_EXPORT',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        diffJson: { businessName: bizRes.data.name },
        strict: true,
      });

      res.status(200).json({
        success: true,
        data: {
          exportedAt: new Date().toISOString(),
          business: bizRes.data,
          warehouses: whRes.data || [],
          commodities: commRes.data || [],
          memberships: memRes.data || [],
          submissions: subRes.data || [],
          transactions: txRes.data || [],
          ledgerEntries: ledgerRes.data || [],
          stockReports: reportsRes.data || [],
        },
      });
    } catch (err) {
      console.error('[Admin Businesses] Offboarding export failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to export offboarding archive.', code: 'OFFBOARDING_EXPORT_FAILED' },
      });
    }
  }
);

/**
 * POST /api/admin/businesses/:id/transfer-owner
 * SUPER_ADMIN only: transfers OWNER membership to another verified active member.
 */
adminBusinessesRouter.post(
  '/:id/transfer-owner',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    const parsed = transferOwnerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { message: parsed.error.issues[0]?.message || 'Invalid transfer request.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const { data: members, error: memErr } = await supabaseAdmin
        .from('business_memberships')
        .select('id, user_id, role, status')
        .eq('business_id', businessId)
        .eq('status', 'ACTIVE');

      if (memErr) {
        res.status(500).json({ success: false, error: { message: memErr.message, code: 'TRANSFER_ERROR' } });
        return;
      }

      const activeMembers = (members || []) as Array<{ id: string; user_id: string; role: string }>;
      const targetMember = activeMembers.find((m) => m.user_id === parsed.data.newOwnerUserId);
      if (!targetMember) {
        res.status(404).json({
          success: false,
          error: { message: 'Target user must already hold an ACTIVE membership in this business.', code: 'MEMBER_NOT_FOUND' },
        });
        return;
      }

      const currentOwners = activeMembers.filter((m) => m.role.toUpperCase() === 'OWNER');
      if (currentOwners.some((o) => o.user_id === parsed.data.newOwnerUserId)) {
        res.status(400).json({
          success: false,
          error: { message: 'Selected member is already the business OWNER.', code: 'ALREADY_OWNER' },
        });
        return;
      }

      const { error: promoteErr } = await supabaseAdmin
        .from('business_memberships')
        .update({ role: 'OWNER' })
        .eq('id', targetMember.id);

      if (promoteErr) {
        res.status(500).json({ success: false, error: { message: promoteErr.message, code: 'PROMOTE_FAILED' } });
        return;
      }

      for (const prevOwner of currentOwners) {
        await supabaseAdmin
          .from('business_memberships')
          .update({ role: 'EMPLOYEE' })
          .eq('id', prevOwner.id);
      }

      await recordPlatformAudit(req, {
        action: 'BUSINESS_OWNER_TRANSFER',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        reason: parsed.data.reason,
        diffJson: {
          previousOwnerIds: currentOwners.map((o) => o.user_id),
          newOwnerUserId: parsed.data.newOwnerUserId,
        },
        strict: true,
      });

      res.status(200).json({
        success: true,
        data: { transferredTo: parsed.data.newOwnerUserId },
      });
    } catch (err) {
      console.error('[Admin Businesses] Owner transfer failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to transfer business ownership.', code: 'OWNER_TRANSFER_FAILED' },
      });
    }
  }
);

/**
 * DELETE /api/admin/businesses/:id/purge
 * SUPER_ADMIN only: permanently erases operational/workspace PII data under DPDP Sec 8(7)
 * while preserving statutory gst_payment_ledger (8 yrs) & platform_admin_audit_logs (1 yr).
 */
adminBusinessesRouter.delete(
  '/:id/purge',
  requireSuperAdmin,
  async (req: Request, res: Response): Promise<void> => {
    const businessId = getParamId(req);
    const parsed = purgeBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: { message: parsed.error.issues[0]?.message || 'Invalid purge confirmation.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const { data: biz, error: bizErr } = await supabaseAdmin
        .from('businesses')
        .select('id, name, is_sandbox, account_status')
        .eq('id', businessId)
        .maybeSingle();

      if (bizErr || !biz) {
        res.status(404).json({ success: false, error: { message: 'Business not found.', code: 'NOT_FOUND' } });
        return;
      }

      if (biz.name.trim() !== parsed.data.confirmBusinessName.trim()) {
        res.status(400).json({
          success: false,
          error: { message: 'Confirmation business name does not match exactly.', code: 'CONFIRMATION_MISMATCH' },
        });
        return;
      }

      // Record audit entry BEFORE removing the business row (ON DELETE SET NULL keeps log intact)
      await recordPlatformAudit(req, {
        action: 'WORKSPACE_PERMANENT_PURGE',
        targetType: 'BUSINESS',
        targetId: businessId,
        targetBusinessId: businessId,
        reason: parsed.data.reason,
        diffJson: {
          purgedBusinessName: biz.name,
          isSandbox: biz.is_sandbox,
          previousStatus: biz.account_status,
        },
        strict: true,
      });

      const { data: purgeResult, error: rpcErr } = await supabaseAdmin.rpc(
        'admin_purge_business_workspace',
        { p_business_id: businessId }
      );

      if (rpcErr) {
        res.status(500).json({
          success: false,
          error: { message: rpcErr.message || 'Workspace purge RPC failed.', code: 'PURGE_FAILED' },
        });
        return;
      }

      const orphanUserIds = Array.isArray((purgeResult as { orphanUserIds?: string[] })?.orphanUserIds)
        ? ((purgeResult as { orphanUserIds: string[] }).orphanUserIds)
        : [];

      let deletedAuthUsers = 0;
      if (parsed.data.deleteOrphanAuthUsers && orphanUserIds.length > 0) {
        for (const uid of orphanUserIds) {
          const { error: delAuthErr } = await supabaseAdmin.auth.admin.deleteUser(uid);
          if (!delAuthErr) deletedAuthUsers += 1;
        }
      }

      res.status(200).json({
        success: true,
        data: {
          purgedBusinessId: businessId,
          purgedBusinessName: biz.name,
          orphanUserCount: orphanUserIds.length,
          deletedAuthUsers,
          gstInvoicesPreserved: true,
        },
      });
    } catch (err) {
      console.error('[Admin Businesses] Purge failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to purge business workspace.', code: 'WORKSPACE_PURGE_ERROR' },
      });
    }
  }
);
