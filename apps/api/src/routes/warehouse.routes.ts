import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient, supabaseAdmin } from '../lib/supabase.js';
import { hasActiveWarehouseAssignment, isOwnerOrAdminRole } from '../lib/membership.js';

export const warehouseRouter = Router();

const optionalTextField = (maxLen: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLen, `${label} must not exceed ${maxLen} characters`)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null));

const optionalCapacityField = z
  .union([z.number(), z.string()])
  .optional()
  .nullable()
  .transform((val, ctx) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'string' && val.trim() === '') return null;
    const parsed = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1_000_000_000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Total capacity must be a positive number up to 1,000,000,000 kg.',
      });
      return z.NEVER;
    }
    return Math.round(parsed * 1000) / 1000;
  });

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
  totalCapacityKg: optionalCapacityField,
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
  total_capacity_kg: number | string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

function mapWarehouse(row: WarehouseRow) {
  const rawCapacity =
    row.total_capacity_kg !== null && row.total_capacity_kg !== undefined
      ? Number(row.total_capacity_kg)
      : null;
  return {
    id: row.id,
    businessId: row.business_id,
    warehouseCode: row.warehouse_code,
    name: row.name,
    address: row.address,
    city: row.city,
    state: row.state,
    storageFocus: row.storage_focus ?? null,
    totalCapacityKg:
      rawCapacity !== null && Number.isFinite(rawCapacity)
        ? Math.round(rawCapacity * 1000) / 1000
        : null,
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
        'id, business_id, warehouse_code, name, address, city, state, storage_focus, total_capacity_kg, status, created_at, updated_at'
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
    const commoditiesByWarehouse = new Map<string, Set<string>>();

    if (isOwnerOrAdmin && warehouseIds.length > 0) {
      const { data: commodityAssignments, error: commodityAssignmentsError } = await userClient
        .from('warehouse_commodities')
        .select('warehouse_id, commodity_id')
        .eq('business_id', membership.businessId)
        .in('warehouse_id', warehouseIds);

      if (commodityAssignmentsError) {
        console.error('[Warehouse Route] Error listing warehouse commodity counts:', commodityAssignmentsError);
        res.status(commodityAssignmentsError.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: commodityAssignmentsError.message || 'Failed to fetch warehouse commodity counts.',
            code: commodityAssignmentsError.code || 'FETCH_WAREHOUSE_COMMODITY_COUNTS_FAILED',
          },
        });
        return;
      }

      for (const assignment of commodityAssignments || []) {
        if (!assignment.warehouse_id || !assignment.commodity_id) continue;
        const commodityIds = commoditiesByWarehouse.get(assignment.warehouse_id) || new Set<string>();
        commodityIds.add(assignment.commodity_id);
        commoditiesByWarehouse.set(assignment.warehouse_id, commodityIds);
      }
    }

    // Enrich warehouses with assigned active employees (for OWNER/ADMIN visibility)
    const employeesByWarehouse = new Map<
      string,
      Array<{ userId: string; fullName: string; employeeCode: string | null }>
    >();

    if (isOwnerOrAdmin && warehouseIds.length > 0) {
      const { data: allAssignRows, error: allAssignError } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );
      if (allAssignError) {
        console.error('[Warehouse Route] Error listing assigned warehouse employees:', allAssignError);
        res.status(allAssignError.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: allAssignError.message || 'Failed to fetch warehouse employee counts.',
            code: allAssignError.code || 'FETCH_WAREHOUSE_EMPLOYEE_COUNTS_FAILED',
          },
        });
        return;
      }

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
        const [membershipResult, profileResult, inviteResult] = await Promise.all([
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
        const employeeLookupError =
          membershipResult.error || profileResult.error || inviteResult.error;
        if (employeeLookupError) {
          console.error('[Warehouse Route] Error resolving warehouse employee counts:', employeeLookupError);
          res.status(employeeLookupError.code === '42501' ? 403 : 500).json({
            success: false,
            error: {
              message:
                employeeLookupError.message || 'Failed to resolve warehouse employee details.',
              code: employeeLookupError.code || 'FETCH_WAREHOUSE_EMPLOYEE_COUNTS_FAILED',
            },
          });
          return;
        }

        const activeEmpMap = new Map<string, string | null>();
        for (const m of membershipResult.data || []) {
          activeEmpMap.set(m.user_id, m.employee_code || null);
        }

        const nameMap = new Map<string, string>();
        for (const inv of inviteResult.data || []) {
          if (inv.accepted_by && inv.full_name?.trim()) {
            nameMap.set(inv.accepted_by, inv.full_name.trim());
          }
        }
        for (const p of profileResult.data || []) {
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

    const warehouses = warehouseRows.map((row) => {
      const assignedEmployees = employeesByWarehouse.get(row.id) || [];
      return {
        ...mapWarehouse(row),
        assignedEmployees,
        assignedEmployeeCount: isOwnerOrAdmin ? assignedEmployees.length : undefined,
        assignedCommodityCount: isOwnerOrAdmin
          ? commoditiesByWarehouse.get(row.id)?.size || 0
          : undefined,
      };
    });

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
        'id, business_id, warehouse_code, name, address, city, state, storage_focus, total_capacity_kg, status, created_at, updated_at'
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

    let assignedEmployees: Array<{
      userId: string;
      fullName: string;
      employeeCode: string | null;
    }> = [];
    if (isOwnerOrAdmin) {
      const { data: assignmentRows, error: assignmentError } = await userClient.rpc(
        'get_business_warehouse_assignments'
      );
      if (assignmentError) {
        console.error('[Warehouse Route] Error loading warehouse employees:', assignmentError);
        res.status(assignmentError.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: assignmentError.message || 'Failed to load assigned employees.',
            code: assignmentError.code || 'FETCH_WAREHOUSE_EMPLOYEES_FAILED',
          },
        });
        return;
      }

      const assignedUserIds = Array.from(
        new Set(
          ((assignmentRows || []) as Array<{ warehouse_id: string; user_id: string }>)
            .filter((assignment) => assignment.warehouse_id === warehouseId)
            .map((assignment) => assignment.user_id)
            .filter((id): id is string => Boolean(id))
        )
      );

      if (assignedUserIds.length > 0) {
        const [membershipResult, profileResult, inviteResult] = await Promise.all([
          userClient
            .from('business_memberships')
            .select('user_id, employee_code')
            .eq('business_id', membership.businessId)
            .eq('role', 'EMPLOYEE')
            .eq('status', 'ACTIVE')
            .in('user_id', assignedUserIds),
          userClient.from('user_profiles').select('id, full_name').in('id', assignedUserIds),
          userClient
            .from('business_invitations')
            .select('accepted_by, full_name')
            .eq('business_id', membership.businessId)
            .eq('status', 'ACCEPTED')
            .in('accepted_by', assignedUserIds),
        ]);
        const lookupError =
          membershipResult.error || profileResult.error || inviteResult.error;
        if (lookupError) {
          console.error('[Warehouse Route] Error resolving warehouse employee names:', lookupError);
          res.status(lookupError.code === '42501' ? 403 : 500).json({
            success: false,
            error: {
              message: lookupError.message || 'Failed to resolve assigned employee details.',
              code: lookupError.code || 'FETCH_WAREHOUSE_EMPLOYEES_FAILED',
            },
          });
          return;
        }

        const activeEmployees = new Map(
          (membershipResult.data || []).map((row) => [row.user_id, row.employee_code || null])
        );
        const employeeNames = new Map<string, string>();
        for (const invite of inviteResult.data || []) {
          if (invite.accepted_by && invite.full_name?.trim()) {
            employeeNames.set(invite.accepted_by, invite.full_name.trim());
          }
        }
        for (const profile of profileResult.data || []) {
          if (profile.id && profile.full_name?.trim()) {
            employeeNames.set(profile.id, profile.full_name.trim());
          }
        }

        assignedEmployees = assignedUserIds
          .filter((id) => activeEmployees.has(id))
          .map((id) => {
            const employeeCode = activeEmployees.get(id) || null;
            return {
              userId: id,
              fullName: employeeNames.get(id) || employeeCode || 'Employee',
              employeeCode,
            };
          });
      }
    }

    res.status(200).json({
      success: true,
      data: {
        warehouse: {
          ...mapWarehouse(warehouseRow as WarehouseRow),
          assignedEmployees,
          assignedEmployeeCount: assignedEmployees.length,
        },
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

const assignWarehouseCommoditiesSchema = z.object({
  commodityIds: z
    .array(z.string().uuid('Invalid commodity ID.'))
    .min(1, 'At least one commodity ID must be provided.'),
});

/**
 * GET /api/warehouses/:id/commodities
 * Fetches commodities assigned to a warehouse.
 * OWNER/ADMIN: any warehouse in their business.
 * EMPLOYEE: only warehouses they are actively assigned to.
 */
warehouseRouter.get(
  '/:id/commodities',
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
        error: { message: 'Invalid warehouse ID.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const warehouseId = idResult.data;

    try {
      const membership = await resolveSingleBusinessMembership(token, userId, res);
      if (!membership) return;

      const userClient = createUserSupabaseClient(token);
      const isOwnerOrAdmin = isOwnerOrAdminRole(membership.role);

      // Verify warehouse belongs to the caller's active business
      const { data: warehouseRow, error: whErr } = await userClient
        .from('warehouses')
        .select('id, status')
        .eq('id', warehouseId)
        .eq('business_id', membership.businessId)
        .maybeSingle();

      if (whErr) {
        res.status(500).json({
          success: false,
          error: { message: whErr.message || 'Failed to verify warehouse.', code: 'LOOKUP_FAILED' },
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

      if (!isOwnerOrAdmin) {
        if ((warehouseRow.status || '').toUpperCase() !== 'ACTIVE') {
          res.status(403).json({
            success: false,
            error: { message: 'This warehouse is not currently active.', code: 'FORBIDDEN' },
          });
          return;
        }

        const { assigned, error: assignCheckErr } = await hasActiveWarehouseAssignment(
          token,
          userId,
          warehouseId
        );
        if (assignCheckErr) {
          res.status(500).json({
            success: false,
            error: { message: assignCheckErr, code: 'ASSIGNMENT_CHECK_FAILED' },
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

      const { data: wcRows, error: wcErr } = await userClient
        .from('warehouse_commodities')
        .select('id, warehouse_id, commodity_id, created_at')
        .eq('business_id', membership.businessId)
        .eq('warehouse_id', warehouseId)
        .order('created_at', { ascending: false });

      if (wcErr) {
        res.status(wcErr.code === '42501' ? 403 : 500).json({
          success: false,
          error: {
            message: wcErr.message || 'Failed to fetch warehouse commodities.',
            code: wcErr.code || 'FETCH_WAREHOUSE_COMMODITIES_FAILED',
          },
        });
        return;
      }

      const commodityIds = Array.from(
        new Set((wcRows || []).map((r) => r.commodity_id).filter(Boolean))
      );

      const commodityMap = new Map<string, { id: string; name: string; is_active: boolean }>();
      if (commodityIds.length > 0) {
        const { data: bcRows } = await userClient
          .from('business_commodities')
          .select('id, name, is_active')
          .eq('business_id', membership.businessId)
          .in('id', commodityIds);

        for (const c of bcRows || []) {
          commodityMap.set(c.id, c);
        }
      }

      const commodities = (wcRows || []).map((wc) => {
        const c = commodityMap.get(wc.commodity_id);
        return {
          assignmentId: wc.id,
          commodityId: wc.commodity_id,
          warehouseId: wc.warehouse_id,
          name: c?.name || 'Commodity',
          isActive: c?.is_active ?? true,
          assignedAt: wc.created_at,
        };
      });

      res.status(200).json({
        success: true,
        data: {
          warehouseId,
          commodities,
        },
      });
    } catch (err) {
      console.error('[Warehouse Route] Error fetching warehouse commodities:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error fetching warehouse commodities.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

/**
 * POST /api/warehouses/:id/commodities
 * Assigns one or multiple active commodities to a warehouse.
 * Preserves existing assignments and prevents duplicates. Restricted to OWNER and ADMIN.
 */
warehouseRouter.post(
  '/:id/commodities',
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
        error: { message: 'Invalid warehouse ID.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const bodyResult = assignWarehouseCommoditiesSchema.safeParse(req.body);
    if (!bodyResult.success) {
      const issue = bodyResult.error.issues[0];
      res.status(400).json({
        success: false,
        error: {
          message: issue?.message || 'Invalid commodityIds payload.',
          code: 'VALIDATION_ERROR',
          details: bodyResult.error.format(),
        },
      });
      return;
    }

    const warehouseId = idResult.data;
    const requestedIds = Array.from(new Set(bodyResult.data.commodityIds));

    try {
      const membership = await resolveSingleBusinessMembership(token, userId, res);
      if (!membership) return;

      if (!isOwnerOrAdminRole(membership.role)) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Only OWNER and ADMIN members can assign commodities to warehouses.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      // 1. Verify warehouse belongs to the caller's business
      const { data: warehouseRow } = await supabaseAdmin
        .from('warehouses')
        .select('id')
        .eq('id', warehouseId)
        .eq('business_id', membership.businessId)
        .maybeSingle();

      if (!warehouseRow) {
        res.status(404).json({
          success: false,
          error: { message: 'Warehouse not found in your business.', code: 'NOT_FOUND' },
        });
        return;
      }

      // 2. Verify all commodities belong to the same business and are ACTIVE
      const { data: validCommodities, error: commErr } = await supabaseAdmin
        .from('business_commodities')
        .select('id, is_active')
        .eq('business_id', membership.businessId)
        .in('id', requestedIds);

      if (commErr) {
        res.status(500).json({
          success: false,
          error: {
            message: commErr.message || 'Failed to verify commodities.',
            code: 'COMMODITY_CHECK_FAILED',
          },
        });
        return;
      }

      const commodityById = new Map((validCommodities || []).map((c) => [c.id, c]));
      for (const cid of requestedIds) {
        const comm = commodityById.get(cid);
        if (!comm) {
          res.status(403).json({
            success: false,
            error: {
              message: 'One or more commodities do not belong to your business.',
              code: 'CROSS_BUSINESS_COMMODITY_REJECTED',
            },
          });
          return;
        }
        if (!comm.is_active) {
          res.status(400).json({
            success: false,
            error: {
              message: 'Inactive commodities cannot be newly assigned to a warehouse.',
              code: 'INACTIVE_COMMODITY',
            },
          });
          return;
        }
      }

      // 3. Preserve existing assignments and insert only new ones
      const { data: existingAssignments } = await supabaseAdmin
        .from('warehouse_commodities')
        .select('commodity_id')
        .eq('business_id', membership.businessId)
        .eq('warehouse_id', warehouseId)
        .in('commodity_id', requestedIds);

      const existingSet = new Set((existingAssignments || []).map((e) => e.commodity_id));
      const toInsert = requestedIds.filter((cid) => !existingSet.has(cid));

      if (toInsert.length > 0) {
        const rows = toInsert.map((cid) => ({
          business_id: membership.businessId,
          warehouse_id: warehouseId,
          commodity_id: cid,
          created_by: userId,
        }));

        const { error: insertErr } = await supabaseAdmin
          .from('warehouse_commodities')
          .insert(rows);

        if (insertErr) {
          if (insertErr.code === '23505') {
            res.status(409).json({
              success: false,
              error: {
                message: 'One or more commodities are already assigned to this warehouse.',
                code: 'DUPLICATE_ASSIGNMENT',
              },
            });
            return;
          }

          res.status(400).json({
            success: false,
            error: {
              message: insertErr.message || 'Failed to assign commodities.',
              code: insertErr.code || 'ASSIGN_COMMODITIES_FAILED',
            },
          });
          return;
        }
      }

      res.status(201).json({
        success: true,
        data: {
          warehouseId,
          addedCommodityIds: toInsert,
          skippedExistingIds: requestedIds.filter((cid) => existingSet.has(cid)),
        },
      });
    } catch (err) {
      console.error('[Warehouse Route] Unexpected error assigning commodities:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error assigning commodities.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

/**
 * DELETE /api/warehouses/:id/commodities/:commodityId
 * Removes a single commodity assignment from a warehouse.
 * Restricted to OWNER and ADMIN.
 */
warehouseRouter.delete(
  '/:id/commodities/:commodityId',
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

    const whIdResult = uuidSchema.safeParse(req.params.id);
    const commIdResult = uuidSchema.safeParse(req.params.commodityId);
    if (!whIdResult.success || !commIdResult.success) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid warehouse ID or commodity ID.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    const warehouseId = whIdResult.data;
    const commodityId = commIdResult.data;

    try {
      const membership = await resolveSingleBusinessMembership(token, userId, res);
      if (!membership) return;

      if (!isOwnerOrAdminRole(membership.role)) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Only OWNER and ADMIN members can remove warehouse commodity assignments.',
            code: 'FORBIDDEN',
          },
        });
        return;
      }

      const { data: deletedRows, error: delErr } = await supabaseAdmin
        .from('warehouse_commodities')
        .delete()
        .eq('business_id', membership.businessId)
        .eq('warehouse_id', warehouseId)
        .eq('commodity_id', commodityId)
        .select('id');

      if (delErr) {
        res.status(400).json({
          success: false,
          error: {
            message: delErr.message || 'Failed to remove commodity assignment.',
            code: delErr.code || 'REMOVE_ASSIGNMENT_FAILED',
          },
        });
        return;
      }

      if (!deletedRows || deletedRows.length === 0) {
        res.status(404).json({
          success: false,
          error: {
            message: 'Commodity assignment not found for this warehouse.',
            code: 'NOT_FOUND',
          },
        });
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          warehouseId,
          commodityId,
        },
      });
    } catch (err) {
      console.error('[Warehouse Route] Unexpected error removing warehouse commodity:', err);
      res.status(500).json({
        success: false,
        error: {
          message: 'Internal server error removing commodity assignment.',
          code: 'INTERNAL_ERROR',
        },
      });
    }
  }
);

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

  const { name, address, city, state, storageFocus, totalCapacityKg } = validationResult.data;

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
      p_total_capacity_kg: totalCapacityKg,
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
  const { name, address, city, state, storageFocus, totalCapacityKg } = validationResult.data;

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
      p_total_capacity_kg: totalCapacityKg,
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
