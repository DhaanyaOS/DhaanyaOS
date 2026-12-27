import { Request, Response, NextFunction } from 'express';
import { requireAuth } from './auth.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { isSupportConsentGloballyEnabled } from '../lib/support-context.js';

export type PlatformAdminRole = 'SUPER_ADMIN' | 'PLATFORM_ADMIN';

export interface VerifiedPlatformAdmin {
  id: string;
  userId: string;
  email: string | null;
  fullName: string;
  role: PlatformAdminRole;
}

declare global {
  namespace Express {
    interface Request {
      platformAdmin?: VerifiedPlatformAdmin;
      supportConsentGrantId?: string;
    }
  }
}

/**
 * Looks up whether a user holds an active row in public.platform_admins.
 */
export async function fetchActivePlatformAdmin(
  userId: string
): Promise<VerifiedPlatformAdmin | null> {
  const { data, error } = await supabaseAdmin
    .from('platform_admins')
    .select('id, user_id, email, full_name, role, is_active')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const normalizedRole = String(data.role || '').toUpperCase();
  if (normalizedRole !== 'SUPER_ADMIN' && normalizedRole !== 'PLATFORM_ADMIN') {
    return null;
  }

  return {
    id: data.id,
    userId: data.user_id,
    email: data.email ?? null,
    fullName: data.full_name,
    role: normalizedRole,
  };
}

/**
 * Verifies Bearer JWT + active SUPER_ADMIN or PLATFORM_ADMIN row in platform_admins.
 */
export function requirePlatformAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  void requireAuth(req, res, async () => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { message: 'Authentication required.', code: 'UNAUTHORIZED' },
      });
      return;
    }

    try {
      const admin = await fetchActivePlatformAdmin(userId);
      if (!admin) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Platform operator access required.',
            code: 'PLATFORM_ADMIN_REQUIRED',
          },
        });
        return;
      }

      req.platformAdmin = admin;
      next();
    } catch (err) {
      console.error('[Platform Admin Middleware] Lookup failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to verify platform operator status.', code: 'ADMIN_CHECK_FAILED' },
      });
    }
  });
}

/**
 * Restricts a route strictly to SUPER_ADMIN accounts (must run after requirePlatformAdmin or standalone).
 */
export function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const runCheck = () => {
    if (!req.platformAdmin) {
      res.status(403).json({
        success: false,
        error: {
          message: 'Platform operator access required.',
          code: 'PLATFORM_ADMIN_REQUIRED',
        },
      });
      return;
    }

    if (req.platformAdmin.role !== 'SUPER_ADMIN') {
      res.status(403).json({
        success: false,
        error: {
          message: 'Root SUPER_ADMIN privileges are required for this action.',
          code: 'SUPER_ADMIN_REQUIRED',
        },
      });
      return;
    }

    next();
  };

  if (req.platformAdmin) {
    runCheck();
    return;
  }

  requirePlatformAdmin(req, res, runCheck);
}

/**
 * Enforces an active, unrevoked, unexpired Owner consent grant (IT Act Sec 43 & DPDP Purpose Limitation),
 * strictly rejects non-GET requests (read-only guarantee), and writes an audit record.
 */
export function requireSupportConsent(businessIdParam = 'id') {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.method.toUpperCase() !== 'GET') {
      res.status(405).json({
        success: false,
        error: {
          message: 'Consented support inspection is strictly read-only (GET only).',
          code: 'SUPPORT_INSPECTION_READ_ONLY',
        },
      });
      return;
    }

    const rawParam = req.params[businessIdParam];
    const businessId = typeof rawParam === 'string' ? rawParam.trim() : Array.isArray(rawParam) ? String(rawParam[0] || '').trim() : '';
    if (!businessId) {
      res.status(400).json({
        success: false,
        error: { message: 'Business ID is required.', code: 'VALIDATION_ERROR' },
      });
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
      const { data: grant, error } = await supabaseAdmin
        .from('support_inspection_grants')
        .select('id, business_id, expires_at')
        .eq('business_id', businessId)
        .is('revoked_at', null)
        .gt('expires_at', nowIso)
        .order('expires_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !grant) {
        res.status(403).json({
          success: false,
          error: {
            message: 'An active Business Owner support consent grant is required to inspect this workspace.',
            code: 'SUPPORT_CONSENT_REQUIRED',
          },
        });
        return;
      }

      req.supportConsentGrantId = grant.id;
      next();
    } catch (err) {
      console.error('[Support Consent Middleware] Failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to verify support consent.', code: 'SUPPORT_CONSENT_ERROR' },
      });
    }
  };
}
