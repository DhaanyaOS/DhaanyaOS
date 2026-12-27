import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireSuperAdmin } from '../../middleware/platform-admin.js';
import { supabaseAdmin } from '../../lib/supabase.js';
import { recordPlatformAudit } from '../../lib/platform-audit.js';

export const adminTeamRouter = Router();

adminTeamRouter.use(requireSuperAdmin);

const addAdminSchema = z.object({
  email: z.string().trim().email('A valid email address is required.'),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  role: z.enum(['SUPER_ADMIN', 'PLATFORM_ADMIN']),
});

const updateAdminSchema = z.object({
  role: z.enum(['SUPER_ADMIN', 'PLATFORM_ADMIN']).optional(),
  isActive: z.boolean().optional(),
  fullName: z.string().trim().min(2).max(120).optional(),
});

/**
 * GET /api/admin/team
 * Lists all platform operators (SUPER_ADMIN only).
 */
adminTeamRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('platform_admins')
      .select('id, user_id, email, full_name, role, is_active, created_by, created_at, updated_at')
      .order('created_at', { ascending: true });

    if (error) {
      res.status(500).json({ success: false, error: { message: error.message, code: 'TEAM_LOAD_FAILED' } });
      return;
    }

    res.status(200).json({ success: true, data: { admins: data || [] } });
  } catch (err) {
    console.error('[Admin Team] List failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to load admin team.', code: 'TEAM_ERROR' } });
  }
});

/**
 * POST /api/admin/team
 * Promotes an existing verified Supabase Auth user to PLATFORM_ADMIN or SUPER_ADMIN.
 */
adminTeamRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  const parsed = addAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error.issues[0]?.message || 'Invalid admin payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  try {
    const { data: usersData, error: usersErr } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 500,
    });

    if (usersErr) {
      res.status(500).json({ success: false, error: { message: usersErr.message, code: 'AUTH_LOOKUP_FAILED' } });
      return;
    }

    const authUser = (usersData?.users || []).find(
      (u) => (u.email || '').toLowerCase() === normalizedEmail
    );

    if (!authUser) {
      res.status(404).json({
        success: false,
        error: {
          message: 'No registered Supabase Auth user found with this email. Create or register their account first.',
          code: 'AUTH_USER_NOT_FOUND',
        },
      });
      return;
    }

    // Check if the user already holds a client business membership
    const { data: clientMemberships } = await supabaseAdmin
      .from('business_memberships')
      .select('id')
      .eq('user_id', authUser.id)
      .eq('status', 'ACTIVE')
      .limit(1);

    if (clientMemberships && clientMemberships.length > 0) {
      res.status(409).json({
        success: false,
        error: {
          message:
            'This account belongs to an active client business membership. Use a dedicated operator email.',
          code: 'CLIENT_MEMBERSHIP_CONFLICT',
        },
      });
      return;
    }

    const { data: created, error: insertErr } = await supabaseAdmin
      .from('platform_admins')
      .insert({
        user_id: authUser.id,
        email: normalizedEmail,
        full_name: parsed.data.fullName,
        role: parsed.data.role,
        created_by: req.platformAdmin!.userId,
      })
      .select('id, user_id, email, full_name, role, is_active, created_at')
      .single();

    if (insertErr) {
      const isDuplicate = insertErr.code === '23505';
      res.status(isDuplicate ? 409 : 500).json({
        success: false,
        error: {
          message: isDuplicate ? 'User is already in the platform admin team.' : insertErr.message,
          code: isDuplicate ? 'DUPLICATE_ADMIN' : 'ADMIN_CREATE_FAILED',
        },
      });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'PLATFORM_ADMIN_ADD',
      targetType: 'PLATFORM_ADMIN',
      targetId: created.id,
      diffJson: { addedUserId: authUser.id, role: parsed.data.role },
      strict: true,
    });

    res.status(201).json({ success: true, data: { admin: created } });
  } catch (err) {
    console.error('[Admin Team] Create failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to add platform admin.', code: 'ADMIN_ADD_ERROR' } });
  }
});

/**
 * PATCH /api/admin/team/:id
 * Updates role or active status of a platform admin (protected by last-SUPER_ADMIN trigger).
 */
adminTeamRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  const id = typeof req.params.id === 'string' ? req.params.id : '';
  const parsed = updateAdminSchema.safeParse(req.body);
  if (!parsed.success || !id) {
    res.status(400).json({
      success: false,
      error: { message: parsed.error?.issues[0]?.message || 'Invalid update payload.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  try {
    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('platform_admins')
      .select('id, user_id, role, is_active, full_name')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      res.status(404).json({ success: false, error: { message: 'Platform admin not found.', code: 'NOT_FOUND' } });
      return;
    }

    const patch: Record<string, unknown> = {};
    if (parsed.data.role !== undefined) patch.role = parsed.data.role;
    if (parsed.data.isActive !== undefined) patch.is_active = parsed.data.isActive;
    if (parsed.data.fullName !== undefined) patch.full_name = parsed.data.fullName;

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('platform_admins')
      .update(patch)
      .eq('id', id)
      .select('id, user_id, email, full_name, role, is_active, updated_at')
      .single();

    if (updateErr) {
      const isLastRoot = updateErr.code === '42501';
      res.status(isLastRoot ? 409 : 500).json({
        success: false,
        error: {
          message: updateErr.message || 'Failed to update admin.',
          code: isLastRoot ? 'LAST_SUPER_ADMIN_PROTECTED' : 'ADMIN_UPDATE_FAILED',
        },
      });
      return;
    }

    await recordPlatformAudit(req, {
      action: 'PLATFORM_ADMIN_UPDATE',
      targetType: 'PLATFORM_ADMIN',
      targetId: id,
      diffJson: {
        before: { role: existing.role, isActive: existing.is_active },
        after: { role: updated.role, isActive: updated.is_active },
      },
      strict: true,
    });

    res.status(200).json({ success: true, data: { admin: updated } });
  } catch (err) {
    console.error('[Admin Team] Update failed:', err);
    res.status(500).json({ success: false, error: { message: 'Failed to update admin.', code: 'TEAM_UPDATE_ERROR' } });
  }
});
