import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requirePlatformAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { recordPlatformAudit } from '../../lib/platform-audit.js';

export const adminOnboardingRouter = Router();

adminOnboardingRouter.use(requirePlatformAdmin);

const createCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4, 'Code must be at least 4 characters.')
    .max(32, 'Code must be 32 characters or less.')
    .transform((v) => v.toUpperCase().replace(/\s+/g, '-')),
  label: z.string().trim().max(120).optional().nullable(),
  maxUses: z.number().int().min(1).max(10000).default(1),
  expiresAt: z.string().datetime().optional().nullable(),
});

const toggleCodeSchema = z.object({
  isActive: z.boolean(),
});

/**
 * GET /api/admin/onboarding/codes
 */
adminOnboardingRouter.get('/codes', async (_req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('business_onboarding_codes')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'CODES_LOAD_FAILED' } });
      return;
    }

    res.status(200).json({ success: true, data: { codes: data || [] } });
  } catch (err) {
    console.error('[Admin Onboarding] List codes failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load onboarding codes.', code: 'CODES_ERROR' } });
  }
});

/**
 * POST /api/admin/onboarding/codes
 */
adminOnboardingRouter.post('/codes', async (req: Request, res: Response): Promise<void> => {
  const parsed = createCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid onboarding code.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('business_onboarding_codes')
      .insert({
        code: parsed.data.code,
        label: parsed.data.label ?? null,
        max_uses: parsed.data.maxUses,
        expires_at: parsed.data.expiresAt ?? null,
        created_by: req.platformAdmin?.userId ?? null,
      })
      .select('*')
      .single();

    if (error) {
      const status = error.code === '23505' ? 409 : 500;
      res.status(status).json({
        success: false,
        error: {
          message: error.code === '23505' ? 'An onboarding code with this value already exists.' : error.message,
          code: error.code === '23505' ? 'DUPLICATE_CODE' : 'CREATE_CODE_FAILED',
        },
      });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'ONBOARDING_CODE_CREATE',
      targetType: 'ONBOARDING_CODE',
      targetId: data.id,
      diffJson: { code: data.code, maxUses: data.max_uses, label: data.label },
    });

    res.status(201).json({ success: true, data: { code: data } });
  } catch (err) {
    console.error('[Admin Onboarding] Create code failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to create code.', code: 'CREATE_CODE_ERROR' } });
  }
});

/**
 * PATCH /api/admin/onboarding/codes/:id
 */
adminOnboardingRouter.patch('/codes/:id', async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const parsed = toggleCodeSchema.safeParse(req.body);
  if (!parsed.success || !id) {
    res.status(400).json({ success: false, error: { message: 'Invalid request.', code: 'VALIDATION_ERROR' } });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('business_onboarding_codes')
      .update({ is_active: parsed.data.isActive })
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error || !data) {
      res.status(404).json({ success: false, error: { message: 'Onboarding code not found.', code: 'NOT_FOUND' } });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'ONBOARDING_CODE_TOGGLE',
      targetType: 'ONBOARDING_CODE',
      targetId: id,
      diffJson: { code: data.code, isActive: data.is_active },
    });

    res.status(200).json({ success: true, data: { code: data } });
  } catch (err) {
    console.error('[Admin Onboarding] Toggle code failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to update code.', code: 'UPDATE_CODE_ERROR' } });
  }
});

/**
 * GET /api/admin/onboarding/invites
 * Cross-business employee invitation diagnostics for stuck or expired onboarding links.
 */
adminOnboardingRouter.get('/invites', async (req: Request, res: Response): Promise<void> => {
  try {
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'PENDING';

    let query = supabaseAdmin
      .from('business_invitations')
      .select('id, business_id, full_name, phone, invited_role, status, expires_at, created_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (statusFilter && statusFilter !== 'ALL') {
      query = query.eq('status', statusFilter);
    }

    const { data: invites, error } = await query;
    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'INVITES_LOAD_FAILED' } });
      return;
    }

    const bizIds = Array.from(new Set((invites || []).map((i) => i.business_id)));
    const bizMap = new Map<string, string>();
    if (bizIds.length > 0) {
      const { data: businesses } = await supabaseAdmin
        .from('businesses')
        .select('id, name')
        .in('id', bizIds);
      for (const b of businesses || []) {
        bizMap.set(b.id, b.name);
      }
    }

    res.status(200).json({
      success: true,
      data: {
        invitations: (invites || []).map((inv) => ({
          id: inv.id,
          businessId: inv.business_id,
          businessName: bizMap.get(inv.business_id) || inv.business_id,
          fullName: inv.full_name,
          phone: inv.phone,
          invitedRole: inv.invited_role,
          status: inv.status,
          expiresAt: inv.expires_at,
          isExpired: Boolean(inv.expires_at && new Date(inv.expires_at).getTime() < Date.now()),
          createdAt: inv.created_at,
        })),
      },
    });
  } catch (err) {
    console.error('[Admin Onboarding] Invites failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load invitations.', code: 'INVITES_ERROR' } });
  }
});

/**
 * POST /api/admin/onboarding/invites/:id/revoke
 * Safely cancels a broken or stuck pending invitation so an owner can re-invite immediately.
 */
adminOnboardingRouter.post('/invites/:id/revoke', async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  if (!id) {
    res.status(400).json({ success: false, error: { message: 'Invitation ID required.', code: 'VALIDATION_ERROR' } });
    return;
  }

  try {
    const { data: updated, error } = await supabaseAdmin
      .from('business_invitations')
      .update({ status: 'REVOKED' })
      .eq('id', id)
      .eq('status', 'PENDING')
      .select('id, business_id, status')
      .maybeSingle();

    if (error || !updated) {
      res.status(404).json({
        success: false,
        error: { message: 'Pending invitation not found or already resolved.', code: 'NOT_FOUND' },
      });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'INVITATION_TROUBLESHOOT_REVOKE',
      targetType: 'INVITATION',
      targetId: id,
      targetBusinessId: updated.business_id,
    });

    res.status(200).json({ success: true, data: { invitation: updated } });
  } catch (err) {
    console.error('[Admin Onboarding] Revoke invite failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to revoke invitation.', code: 'REVOKE_ERROR' } });
  }
});

/**
 * GET /api/admin/onboarding/unboarded-users
 * Finds Auth accounts that registered but never completed onboarding (excluding platform admins).
 */
adminOnboardingRouter.get('/unboarded-users', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [usersPage, membershipsRes, adminsRes] = await Promise.all([
      supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 }),
      supabaseAdmin.from('business_memberships').select('user_id').eq('status', 'ACTIVE'),
      supabaseAdmin.from('platform_admins').select('user_id'),
    ]);

    if (usersPage.error) {
      res.status(500).json({
        success: false,
        error: { message: usersPage.error.message, code: 'LIST_USERS_FAILED' },
      });
      return;
    }

    const activeMemberSet = new Set((membershipsRes.data || []).map((m) => m.user_id));
    const adminSet = new Set((adminsRes.data || []).map((a) => a.user_id));

    const unboarded = (usersPage.data?.users || [])
      .filter((u) => !activeMemberSet.has(u.id) && !adminSet.has(u.id))
      .map((u) => ({
        id: u.id,
        email: u.email ?? null,
        createdAt: u.created_at,
        emailConfirmedAt: u.email_confirmed_at ?? null,
        lastSignInAt: u.last_sign_in_at ?? null,
        fullName:
          typeof u.user_metadata?.full_name === 'string' ? u.user_metadata.full_name : null,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100);

    res.status(200).json({ success: true, data: { users: unboarded } });
  } catch (err) {
    console.error('[Admin Onboarding] Unboarded users failed:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to inspect unboarded users.', code: 'UNBOARDED_USERS_ERROR' },
    });
  }
});
