import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';

export const employeeRouter = Router();

const uuidSchema = z.string().uuid('Invalid user ID.');
const updateWarehousesSchema = z.object({
  warehouseIds: z.array(z.string().uuid('Invalid warehouse ID.')),
});

/**
 * Resolves the authenticated user's single unambiguous ACTIVE business membership.
 * Always filters by user_id = authenticated JWT user ID and status = 'ACTIVE'.
 */
async function resolveCallerActiveMembership(
  token: string,
  userId: string,
  res: Response
): Promise<{ businessId: string; role: string } | null> {
  const userClient = createUserSupabaseClient(token);

  const { data: memberships, error } = await userClient
    .from('business_memberships')
    .select('id, business_id, role, status, created_at')
    .eq('user_id', userId)
    .eq('status', 'ACTIVE')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Employee Route] Membership lookup error:', error.message);
    res.status(500).json({
      success: false,
      error: {
        message: error.message || 'Failed to verify business membership.',
        code: 'MEMBERSHIP_LOOKUP_FAILED',
      },
    });
    return null;
  }

  if (!memberships || memberships.length === 0) {
    res.status(403).json({
      success: false,
      error: {
        message: 'No active business membership found.',
        code: 'NO_ACTIVE_BUSINESS',
      },
    });
    return null;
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
    return null;
  }

  return {
    businessId: memberships[0].business_id,
    role: memberships[0].role,
  };
}

/**
 * GET /api/employees
 * Lists active EMPLOYEE memberships (primary source of truth: business_memberships)
 * and separately returns pending EMPLOYEE invitations for the caller's business.
 * Runs strictly under the authenticated OWNER/ADMIN user's JWT and RLS.
 */
employeeRouter.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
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

  try {
    const callerMembership = await resolveCallerActiveMembership(token, userId, res);
    if (!callerMembership) return;

    const callerRole = (callerMembership.role || '').toUpperCase();
    if (callerRole !== 'OWNER' && callerRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can view business employees.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    const businessId = callerMembership.businessId;

    // 1. Primary source of truth: ACTIVE EMPLOYEE memberships in this business
    const { data: membershipRows, error: memError } = await userClient
      .from('business_memberships')
      .select('id, user_id, employee_code, role, status, joined_at, created_at')
      .eq('business_id', businessId)
      .eq('role', 'EMPLOYEE')
      .eq('status', 'ACTIVE')
      .order('created_at', { ascending: false });

    if (memError) {
      console.error('[Employee Route] Error fetching employee memberships:', memError.message);
      res.status(memError.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: memError.message || 'Failed to fetch employees.',
          code: memError.code || 'FETCH_EMPLOYEES_FAILED',
        },
      });
      return;
    }

    const activeMemberships = membershipRows || [];
    const employeeUserIds = activeMemberships
      .map((m) => m.user_id)
      .filter((id): id is string => Boolean(id));

    // 2. Fetch user_profiles for active employees (graceful if RLS limits cross-user profile reads)
    const profileMap = new Map<string, { full_name?: string | null; phone?: string | null }>();
    if (employeeUserIds.length > 0) {
      const { data: profiles } = await userClient
        .from('user_profiles')
        .select('id, full_name, phone')
        .in('id', employeeUserIds);

      for (const p of profiles || []) {
        profileMap.set(p.id, { full_name: p.full_name, phone: p.phone });
      }
    }

    // 3. Fetch business_invitations for this business (NEVER touch business_invitation_secrets)
    const { data: invitationRows } = await userClient
      .from('business_invitations')
      .select('id, full_name, phone, invited_role, status, accepted_by, expires_at, created_at')
      .eq('business_id', businessId)
      .eq('invited_role', 'EMPLOYEE')
      .order('created_at', { ascending: false });

    const acceptedInviteByUser = new Map<
      string,
      { full_name?: string | null; phone?: string | null }
    >();
    const pendingInvitations: Array<{
      id: string;
      fullName: string;
      phone: string | null;
      invitedRole: string;
      status: string;
      expiresAt: string;
      createdAt: string;
    }> = [];

    const nowMs = Date.now();
    for (const inv of invitationRows || []) {
      const invStatus = (inv.status || '').toUpperCase();
      if (invStatus === 'ACCEPTED' && inv.accepted_by) {
        if (!acceptedInviteByUser.has(inv.accepted_by)) {
          acceptedInviteByUser.set(inv.accepted_by, {
            full_name: inv.full_name,
            phone: inv.phone,
          });
        }
      } else if (
        invStatus === 'PENDING' &&
        inv.expires_at &&
        new Date(inv.expires_at).getTime() > nowMs
      ) {
        pendingInvitations.push({
          id: inv.id,
          fullName: inv.full_name || '',
          phone: inv.phone || null,
          invitedRole: inv.invited_role,
          status: inv.status,
          expiresAt: inv.expires_at,
          createdAt: inv.created_at,
        });
      }
    }

    // 4. Fetch warehouse assignments (graceful if no assignments exist yet)
    const warehousesByUser = new Map<
      string,
      Array<{ id: string; name: string; warehouseCode: string }>
    >();

    if (employeeUserIds.length > 0) {
      const { data: assignmentRows } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );

      const employeeIdSet = new Set(employeeUserIds);
      const filteredAssignments = ((assignmentRows || []) as Array<{
        warehouse_id: string;
        user_id: string;
      }>).filter((a) => a.user_id && employeeIdSet.has(a.user_id));

      if (filteredAssignments.length > 0) {
        const warehouseIds = Array.from(
          new Set(
            filteredAssignments
              .map((a) => a.warehouse_id)
              .filter((id): id is string => Boolean(id))
          )
        );

        const warehouseMap = new Map<
          string,
          { id: string; name: string; warehouseCode: string }
        >();
        if (warehouseIds.length > 0) {
          const { data: whRows } = await userClient
            .from('warehouses')
            .select('id, name, warehouse_code')
            .eq('business_id', businessId)
            .in('id', warehouseIds);

          for (const w of whRows || []) {
            warehouseMap.set(w.id, {
              id: w.id,
              name: w.name,
              warehouseCode: w.warehouse_code,
            });
          }
        }

        for (const a of filteredAssignments) {
          const wh = warehouseMap.get(a.warehouse_id);
          if (!wh || !a.user_id) continue;
          const list = warehousesByUser.get(a.user_id) || [];
          list.push(wh);
          warehousesByUser.set(a.user_id, list);
        }
      }
    }

    // 5. Assemble sanitized active employee records (never expose token hashes or synthetic auth emails)
    const employees = activeMemberships.map((m) => {
      const profile = profileMap.get(m.user_id);
      const acceptedInvite = acceptedInviteByUser.get(m.user_id);
      const fullName =
        profile?.full_name?.trim() ||
        acceptedInvite?.full_name?.trim() ||
        m.employee_code ||
        'Employee';
      const phone = profile?.phone?.trim() || acceptedInvite?.phone?.trim() || null;

      return {
        membershipId: m.id,
        userId: m.user_id,
        employeeCode: m.employee_code || null,
        fullName,
        phone,
        role: m.role,
        status: m.status,
        joinedAt: m.joined_at || m.created_at,
        warehouses: warehousesByUser.get(m.user_id) || [],
      };
    });

    res.status(200).json({
      success: true,
      data: {
        employees,
        pendingInvitations,
        role: callerMembership.role,
      },
    });
  } catch (err) {
    console.error('[Employee Route] Unexpected error listing employees:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error fetching employees.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * GET /api/employees/:userId/warehouses
 * Fetches the target active employee's current warehouse assignments in the caller's business.
 * Restricted to OWNER and ADMIN.
 */
employeeRouter.get('/:userId/warehouses', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const callerId = req.user?.id;

  if (!token || !callerId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  const userIdResult = uuidSchema.safeParse(req.params.userId);
  if (!userIdResult.success) {
    res.status(400).json({
      success: false,
      error: { message: 'Invalid employee user ID.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const targetUserId = userIdResult.data;

  try {
    const callerMembership = await resolveCallerActiveMembership(token, callerId, res);
    if (!callerMembership) return;

    const callerRole = (callerMembership.role || '').toUpperCase();
    if (callerRole !== 'OWNER' && callerRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: { message: 'Only OWNER and ADMIN members can view employee warehouse assignments.', code: 'FORBIDDEN' },
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    const businessId = callerMembership.businessId;

    // Verify target is an ACTIVE EMPLOYEE in the same business
    const { data: targetMem, error: targetErr } = await userClient
      .from('business_memberships')
      .select('id, user_id, role, status')
      .eq('business_id', businessId)
      .eq('user_id', targetUserId)
      .eq('role', 'EMPLOYEE')
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (targetErr) {
      res.status(500).json({
        success: false,
        error: { message: targetErr.message || 'Failed to verify employee membership.', code: 'LOOKUP_FAILED' },
      });
      return;
    }

    if (!targetMem) {
      res.status(404).json({
        success: false,
        error: { message: 'Active employee not found in your business.', code: 'EMPLOYEE_NOT_FOUND' },
      });
      return;
    }

    const { data: assignments, error: assignErr } = await userClient.rpc(
      'get_business_warehouse_assignments'
    );

    if (assignErr) {
      res.status(assignErr.code === '42501' ? 403 : 500).json({
        success: false,
        error: { message: assignErr.message || 'Failed to load warehouse assignments.', code: assignErr.code || 'FETCH_FAILED' },
      });
      return;
    }

    const warehouseIds = ((assignments || []) as Array<{ warehouse_id: string; user_id: string }>)
      .filter((a) => a.user_id === targetUserId)
      .map((a) => a.warehouse_id)
      .filter((id): id is string => Boolean(id));

    res.status(200).json({
      success: true,
      data: {
        userId: targetUserId,
        warehouseIds,
      },
    });
  } catch (err) {
    console.error('[Employee Route] Unexpected error fetching employee warehouses:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error fetching warehouse assignments.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * PUT /api/employees/:userId/warehouses
 * Atomically reconciles an active employee's warehouse assignments (additions & removals).
 * Preserves unchanged assignments; never modifies employee role or membership status.
 * Restricted to OWNER and ADMIN.
 */
employeeRouter.put('/:userId/warehouses', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  const callerId = req.user?.id;

  if (!token || !callerId) {
    res.status(401).json({
      success: false,
      error: { message: 'Authentication token missing.', code: 'UNAUTHORIZED' },
    });
    return;
  }

  const userIdResult = uuidSchema.safeParse(req.params.userId);
  if (!userIdResult.success) {
    res.status(400).json({
      success: false,
      error: { message: 'Invalid employee user ID.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const bodyResult = updateWarehousesSchema.safeParse(req.body);
  if (!bodyResult.success) {
    const issue = bodyResult.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid warehouseIds payload.',
        code: 'VALIDATION_ERROR',
      },
    });
    return;
  }

  const targetUserId = userIdResult.data;
  const desiredWarehouseIds = Array.from(new Set(bodyResult.data.warehouseIds));

  try {
    // 1. Resolve caller's active membership and enforce OWNER/ADMIN
    const callerMembership = await resolveCallerActiveMembership(token, callerId, res);
    if (!callerMembership) return;

    const callerRole = (callerMembership.role || '').toUpperCase();
    if (callerRole !== 'OWNER' && callerRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can assign warehouses.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    const businessId = callerMembership.businessId;

    // 2. Verify target employee is an ACTIVE EMPLOYEE in the exact same business
    const { data: targetMembership, error: targetErr } = await userClient
      .from('business_memberships')
      .select('id, user_id, role, status')
      .eq('business_id', businessId)
      .eq('user_id', targetUserId)
      .eq('role', 'EMPLOYEE')
      .eq('status', 'ACTIVE')
      .maybeSingle();

    if (targetErr) {
      res.status(500).json({
        success: false,
        error: { message: targetErr.message || 'Failed to verify target employee.', code: 'LOOKUP_FAILED' },
      });
      return;
    }

    if (!targetMembership) {
      res.status(404).json({
        success: false,
        error: {
          message: 'Active employee not found in your business.',
          code: 'EMPLOYEE_NOT_FOUND',
        },
      });
      return;
    }

    // 3. Verify every selected warehouse belongs to the same business
    if (desiredWarehouseIds.length > 0) {
      const { data: validWarehouses, error: whCheckErr } = await userClient
        .from('warehouses')
        .select('id')
        .eq('business_id', businessId)
        .in('id', desiredWarehouseIds);

      if (whCheckErr) {
        res.status(500).json({
          success: false,
          error: { message: whCheckErr.message || 'Failed to verify warehouses.', code: 'WAREHOUSE_CHECK_FAILED' },
        });
        return;
      }

      const validIdSet = new Set((validWarehouses || []).map((w) => w.id));
      const invalidIds = desiredWarehouseIds.filter((id) => !validIdSet.has(id));
      if (invalidIds.length > 0) {
        res.status(403).json({
          success: false,
          error: {
            message: 'One or more selected warehouses do not belong to your business.',
            code: 'CROSS_BUSINESS_WAREHOUSE_REJECTED',
          },
        });
        return;
      }
    }

    // 4. Atomically sync assignments in PostgreSQL under auth.uid()
    const { data: syncedIds, error: syncErr } = await userClient.rpc(
      'sync_employee_warehouse_assignments',
      {
        p_employee_user_id: targetUserId,
        p_warehouse_ids: desiredWarehouseIds,
      }
    );

    if (syncErr) {
      console.error('[Employee Route] sync_employee_warehouse_assignments RPC error:', syncErr);
      if (syncErr.code === 'P0002') {
        res.status(404).json({
          success: false,
          error: {
            message: syncErr.message || 'Active employee not found in your business.',
            code: 'EMPLOYEE_NOT_FOUND',
          },
        });
        return;
      }

      if (syncErr.code === '42501') {
        res.status(403).json({
          success: false,
          error: {
            message: syncErr.message || 'You do not have permission to assign these warehouses.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: syncErr.message || 'Failed to save warehouse assignments.',
          code: syncErr.code || 'ASSIGNMENT_SYNC_FAILED',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        userId: targetUserId,
        warehouseIds: Array.isArray(syncedIds) ? syncedIds : desiredWarehouseIds,
      },
    });
  } catch (err) {
    console.error('[Employee Route] Unexpected error saving warehouse assignments:', {
      message: err instanceof Error ? err.message : 'Unknown error',
    });
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error saving warehouse assignments.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});
