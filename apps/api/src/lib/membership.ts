import { Response } from 'express';
import { createUserSupabaseClient } from './supabase.js';

export interface ActiveCallerMembership {
  businessId: string;
  role: string;
}

/**
 * Resolves the authenticated user's single unambiguous ACTIVE business membership.
 * Always filters by user_id = verified JWT user ID and status = 'ACTIVE'.
 */
export async function resolveCallerActiveMembership(
  token: string,
  userId: string,
  res: Response
): Promise<ActiveCallerMembership | null> {
  const userClient = createUserSupabaseClient(token);

  const { data: memberships, error } = await userClient
    .from('business_memberships')
    .select('id, business_id, role, status, created_at')
    .eq('user_id', userId)
    .eq('status', 'ACTIVE')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[Membership Helper] Lookup error:', error.message);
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

export function isOwnerOrAdminRole(role: string): boolean {
  const upper = (role || '').toUpperCase();
  return upper === 'OWNER' || upper === 'ADMIN';
}

/**
 * Verifies that an EMPLOYEE user has an ACTIVE assignment in warehouse_assignments
 * for the specified warehouse within their active business.
 */
export async function hasActiveWarehouseAssignment(
  token: string,
  userId: string,
  warehouseId: string
): Promise<{ assigned: boolean; error?: string }> {
  const userClient = createUserSupabaseClient(token);
  const { data, error } = await userClient.rpc('get_business_warehouse_assignments');

  if (error) {
    return { assigned: false, error: error.message || 'Failed to verify warehouse assignment.' };
  }

  const rows = (data || []) as Array<{ warehouse_id: string; user_id: string }>;
  const assigned = rows.some((r) => r.user_id === userId && r.warehouse_id === warehouseId);
  return { assigned };
}
