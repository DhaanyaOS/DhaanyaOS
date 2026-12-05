import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';

export const warehouseRouter = Router();

const optionalTextField = (maxLen: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLen, `${label} must not exceed ${maxLen} characters`)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));

// Note: warehouseCode is NOT accepted from the client; it is generated atomically in PostgreSQL.
const warehousePayloadSchema = z.object({
  name: z
    .string({ required_error: 'Warehouse name is required.' })
    .trim()
    .min(2, 'Warehouse name must be at least 2 characters.')
    .max(100, 'Warehouse name must not exceed 100 characters.'),
  address: optionalTextField(250, 'Address'),
  city: optionalTextField(100, 'City'),
  state: optionalTextField(100, 'State'),
  storageFocus: optionalTextField(100, 'Storage focus'),
});

const uuidSchema = z.string().uuid('Invalid warehouse ID.');

interface WarehouseRow {
  id: string;
  business_id: string;
  warehouse_code: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  storage_focus: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

function mapWarehouse(row: WarehouseRow) {
  return {
    id: row.id,
    businessId: row.business_id,
    warehouseCode: row.warehouse_code,
    name: row.name,
    address: row.address,
    city: row.city,
    state: row.state,
    storageFocus: row.storage_focus ?? null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Resolves the authenticated user's single unambiguous active business membership.
 * Returns 409 Conflict if multiple active memberships exist, or 403 if none exist.
 */
async function resolveSingleBusinessMembership(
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
    console.error('[Warehouse Route] Membership lookup error:', error);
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
        message: 'No active business membership found. Please complete business onboarding first.',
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
 * GET /api/warehouses
 * Returns warehouses belonging to the authenticated user's active business under RLS.
 */
warehouseRouter.get('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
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
    const membership = await resolveSingleBusinessMembership(token, userId, res);
    if (!membership) return;

    const userClient = createUserSupabaseClient(token);
    const callerRole = (membership.role || '').toUpperCase();
    const isOwnerOrAdmin = callerRole === 'OWNER' || callerRole === 'ADMIN';

    let assignedWarehouseIdFilter: string[] | null = null;
    if (!isOwnerOrAdmin) {
      // Employees may only view warehouses explicitly assigned to them with status ACTIVE
      const { data: myAssignments, error: myAssignErr } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );

      if (myAssignErr) {
        console.error('[Warehouse Route] Error checking employee assignments:', myAssignErr);
        res.status(myAssignErr.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: myAssignErr.message || 'Failed to verify warehouse access.',
            code: myAssignErr.code || 'FETCH_ASSIGNMENTS_FAILED',
          },
        });
        return;
      }

      assignedWarehouseIdFilter = ((myAssignments || []) as Array<{ warehouse_id: string; user_id: string }>)
        .filter((a) => a.user_id === userId)
        .map((a) => a.warehouse_id)
        .filter((id): id is string => Boolean(id));

      if (assignedWarehouseIdFilter.length === 0) {
        res.status(200).json({
          success: true,
          data: {
            warehouses: [],
            role: membership.role,
          },
        });
        return;
      }
    }

    let warehouseQuery = userClient
      .from('warehouses')
      .select(
        'id, business_id, warehouse_code, name, address, city, state, storage_focus, status, created_at, updated_at'
      )
      .eq('business_id', membership.businessId)
      .order('created_at', { ascending: false });

    if (assignedWarehouseIdFilter !== null) {
      warehouseQuery = warehouseQuery
        .in('id', assignedWarehouseIdFilter)
        .eq('status', 'ACTIVE');
    }

    const { data, error } = await warehouseQuery;

    if (error) {
      console.error('[Warehouse Route] Error listing warehouses:', error);
      const statusCode = error.code === '42501' ? 403 : 500;
      res.status(statusCode).json({
        success: false,
        error: {
          message: error.message || 'Failed to fetch warehouses.',
          code: error.code || 'FETCH_WAREHOUSES_FAILED',
        },
      });
      return;
    }

    const warehouseRows = (data || []) as WarehouseRow[];
    const warehouseIds = warehouseRows.map((w) => w.id);

    // Enrich warehouses with assigned active employees (for OWNER/ADMIN visibility)
    const employeesByWarehouse = new Map<
      string,
      Array<{ userId: string; fullName: string; employeeCode: string | null }>
    >();

    if (isOwnerOrAdmin && warehouseIds.length > 0) {
      const { data: allAssignRows } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );

      const warehouseIdSet = new Set(warehouseIds);
      const assignRows = ((allAssignRows || []) as Array<{
        warehouse_id: string;
        user_id: string;
      }>).filter((a) => a.warehouse_id && warehouseIdSet.has(a.warehouse_id));

      const assignedUserIds = Array.from(
        new Set(
          (assignRows || [])
            .map((a) => a.user_id)
            .filter((id): id is string => Boolean(id))
        )
      );

      if (assignedUserIds.length > 0) {
        const [{ data: empMemberships }, { data: profiles }, { data: acceptedInvites }] =
          await Promise.all([
            userClient
              .from('business_memberships')
              .select('user_id, employee_code, role, status')
              .eq('business_id', membership.businessId)
              .eq('role', 'EMPLOYEE')
              .eq('status', 'ACTIVE')
              .in('user_id', assignedUserIds),
            userClient
              .from('user_profiles')
              .select('id, full_name')
              .in('id', assignedUserIds),
            userClient
              .from('business_invitations')
              .select('accepted_by, full_name')
              .eq('business_id', membership.businessId)
              .eq('status', 'ACCEPTED')
              .in('accepted_by', assignedUserIds),
          ]);

        const activeEmpMap = new Map<string, string | null>();
        for (const m of empMemberships || []) {
          activeEmpMap.set(m.user_id, m.employee_code || null);
        }

        const nameMap = new Map<string, string>();
        for (const inv of acceptedInvites || []) {
          if (inv.accepted_by && inv.full_name?.trim()) {
            nameMap.set(inv.accepted_by, inv.full_name.trim());
          }
        }
        for (const p of profiles || []) {
          if (p.id && p.full_name?.trim()) {
            nameMap.set(p.id, p.full_name.trim());
          }
        }

        const seenPerWarehouse = new Map<string, Set<string>>();
        for (const a of assignRows || []) {
          if (!a.warehouse_id || !a.user_id || !activeEmpMap.has(a.user_id)) continue;

          const seen = seenPerWarehouse.get(a.warehouse_id) || new Set<string>();
          if (seen.has(a.user_id)) continue;
          seen.add(a.user_id);
          seenPerWarehouse.set(a.warehouse_id, seen);

          const empCode = activeEmpMap.get(a.user_id) ?? null;
          const fullName = nameMap.get(a.user_id) || empCode || 'Employee';
          const list = employeesByWarehouse.get(a.warehouse_id) || [];
          list.push({
            userId: a.user_id,
            fullName,
            employeeCode: empCode,
          });
          employeesByWarehouse.set(a.warehouse_id, list);
        }
      }
    }

    const warehouses = warehouseRows.map((row) => ({
      ...mapWarehouse(row),
      assignedEmployees: employeesByWarehouse.get(row.id) || [],
    }));

    res.status(200).json({
      success: true,
      data: {
        warehouses,
        role: membership.role,
      },
    });
  } catch (err) {
    console.error('[Warehouse Route] Unexpected error listing warehouses:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error fetching warehouses.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * GET /api/warehouses/:id
 * Retrieves a single warehouse for the caller's active business.
 * For EMPLOYEE users, strictly enforces an ACTIVE assignment in warehouse_assignments (403 otherwise).
 */
warehouseRouter.get('/:id', requireAuth, async (req: Request, res: Response): Promise<void> => {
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
      error: { message: 'Invalid warehouse ID.', code: 'VALIDATION_ERROR' },
    });
    return;
  }

  const warehouseId = idResult.data;

  try {
    const membership = await resolveSingleBusinessMembership(token, userId, res);
    if (!membership) return;

    const userClient = createUserSupabaseClient(token);
    const callerRole = (membership.role || '').toUpperCase();
    const isOwnerOrAdmin = callerRole === 'OWNER' || callerRole === 'ADMIN';

    // 1. Verify warehouse exists and belongs to the caller's active business
    const { data: warehouseRow, error: whErr } = await userClient
      .from('warehouses')
      .select(
        'id, business_id, warehouse_code, name, address, city, state, storage_focus, status, created_at, updated_at'
      )
      .eq('id', warehouseId)
      .eq('business_id', membership.businessId)
      .maybeSingle();

    if (whErr) {
      console.error('[Warehouse Route] Error fetching warehouse detail:', whErr);
      res.status(whErr.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: whErr.message || 'Failed to fetch warehouse.',
          code: whErr.code || 'FETCH_WAREHOUSE_FAILED',
        },
      });
      return;
    }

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

    // 2. For EMPLOYEE role, enforce active warehouse status + active warehouse_assignments row
    if (!isOwnerOrAdmin) {
      if ((warehouseRow.status || '').toUpperCase() !== 'ACTIVE') {
        res.status(403).json({
          success: false,
          error: {
            message: 'This warehouse is not currently active.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      const { data: myAssignments, error: assignErr } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );

      if (assignErr) {
        console.error('[Warehouse Route] Error verifying warehouse assignment:', assignErr);
        res.status(assignErr.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: assignErr.message || 'Failed to verify warehouse assignment.',
            code: assignErr.code || 'ASSIGNMENT_CHECK_FAILED',
          },
        });
        return;
      }

      const hasAssignment = ((myAssignments || []) as Array<{ warehouse_id: string; user_id: string }>).some(
        (a) => a.user_id === userId && a.warehouse_id === warehouseId
      );

      if (!hasAssignment) {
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

    res.status(200).json({
      success: true,
      data: {
        warehouse: mapWarehouse(warehouseRow as WarehouseRow),
        role: membership.role,
      },
    });
  } catch (err) {
    console.error('[Warehouse Route] Unexpected error fetching warehouse detail:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error fetching warehouse.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * POST /api/warehouses
 * Creates a new warehouse with an atomic, server-generated code (WH-001, WH-002, ...).
 * Restricted to OWNER and ADMIN memberships via public.create_warehouse RPC.
 */
warehouseRouter.post('/', requireAuth, async (req: Request, res: Response): Promise<void> => {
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

  const validationResult = warehousePayloadSchema.safeParse(req.body);
  if (!validationResult.success) {
    const issue = validationResult.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid warehouse payload.',
        code: 'VALIDATION_ERROR',
        details: validationResult.error.format(),
      },
    });
    return;
  }

  const { name, address, city, state, storageFocus } = validationResult.data;

  try {
    const membership = await resolveSingleBusinessMembership(token, userId, res);
    if (!membership) return;

    const normalizedRole = (membership.role || '').toUpperCase();
    if (normalizedRole !== 'OWNER' && normalizedRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can create warehouses.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    const { data: created, error: rpcError } = await userClient.rpc('create_warehouse', {
      p_name: name,
      p_address: address,
      p_city: city,
      p_state: state,
      p_storage_focus: storageFocus,
    });

    if (rpcError) {
      console.error('[Warehouse Route] create_warehouse RPC error:', rpcError);

      if (rpcError.code === '21000') {
        res.status(409).json({
          success: false,
          error: {
            message: rpcError.message || 'Ambiguous business membership.',
            code: 'AMBIGUOUS_BUSINESS_MEMBERSHIP',
          },
        });
        return;
      }

      if (rpcError.code === '23505') {
        res.status(409).json({
          success: false,
          error: {
            message: 'Warehouse code conflict occurred. Please retry.',
            code: 'DUPLICATE_WAREHOUSE_CODE',
          },
        });
        return;
      }

      if (rpcError.code === '42501') {
        res.status(403).json({
          success: false,
          error: {
            message: rpcError.message || 'You do not have permission to create warehouses.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: rpcError.message || 'Failed to create warehouse.',
          code: rpcError.code || 'WAREHOUSE_CREATION_FAILED',
        },
      });
      return;
    }

    const row = Array.isArray(created) ? created[0] : created;
    res.status(201).json({
      success: true,
      data: {
        warehouse: mapWarehouse(row as WarehouseRow),
      },
    });
  } catch (err) {
    console.error('[Warehouse Route] Unexpected error creating warehouse:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error creating warehouse.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * PATCH /api/warehouses/:id
 * Edits mutable warehouse fields (name, address, city, state, storageFocus) via public.update_warehouse RPC.
 * Warehouse ID, warehouseCode, and businessId remain strictly immutable.
 */
async function handleUpdateWarehouse(req: Request, res: Response): Promise<void> {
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

  const idResult = uuidSchema.safeParse(req.params.id);
  if (!idResult.success) {
    res.status(400).json({
      success: false,
      error: {
        message: 'Invalid warehouse ID.',
        code: 'VALIDATION_ERROR',
      },
    });
    return;
  }

  const validationResult = warehousePayloadSchema.safeParse(req.body);
  if (!validationResult.success) {
    const issue = validationResult.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid warehouse payload.',
        code: 'VALIDATION_ERROR',
        details: validationResult.error.format(),
      },
    });
    return;
  }

  const warehouseId = idResult.data;
  const { name, address, city, state, storageFocus } = validationResult.data;

  try {
    const membership = await resolveSingleBusinessMembership(token, userId, res);
    if (!membership) return;

    const normalizedRole = (membership.role || '').toUpperCase();
    if (normalizedRole !== 'OWNER' && normalizedRole !== 'ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Only OWNER and ADMIN members can edit warehouses.',
          code: 'FORBIDDEN',
        },
      });
      return;
    }

    const userClient = createUserSupabaseClient(token);
    const { data: updated, error: rpcError } = await userClient.rpc('update_warehouse', {
      p_warehouse_id: warehouseId,
      p_name: name,
      p_address: address,
      p_city: city,
      p_state: state,
      p_storage_focus: storageFocus,
    });

    if (rpcError) {
      console.error('[Warehouse Route] update_warehouse RPC error:', rpcError);

      if (rpcError.code === 'P0002') {
        res.status(404).json({
          success: false,
          error: {
            message: 'Warehouse not found.',
            code: 'NOT_FOUND',
          },
        });
        return;
      }

      if (rpcError.code === '42501') {
        res.status(403).json({
          success: false,
          error: {
            message: rpcError.message || 'You do not have permission to edit this warehouse.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      res.status(400).json({
        success: false,
        error: {
          message: rpcError.message || 'Failed to update warehouse.',
          code: rpcError.code || 'WAREHOUSE_UPDATE_FAILED',
        },
      });
      return;
    }

    const row = Array.isArray(updated) ? updated[0] : updated;
    res.status(200).json({
      success: true,
      data: {
        warehouse: mapWarehouse(row as WarehouseRow),
      },
    });
  } catch (err) {
    console.error('[Warehouse Route] Unexpected error updating warehouse:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error updating warehouse.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
}

warehouseRouter.patch('/:id', requireAuth, handleUpdateWarehouse);
warehouseRouter.put('/:id', requireAuth, handleUpdateWarehouse);
