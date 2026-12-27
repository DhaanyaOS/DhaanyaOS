import { NextFunction, Request, Response } from 'express';
import { requireAuth } from './auth.js';
import { fetchActivePlatformAdmin } from './platform-admin.js';
import { supabaseAdmin } from '../lib/supabase.js';
import {
  isSupportConsentGloballyEnabled,
  maskSupportSensitiveData,
  supportContextStorage,
} from '../lib/support-context.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare global {
  namespace Express {
    interface Request {
      isSupportInspection?: boolean;
      supportBusinessId?: string;
      supportConsentExpiresAt?: string;
    }
  }
}

/**
 * Hard Read-Only & Active Consent Enforcement Middleware for tenant `/api/*` requests
 * executed during a Platform Admin's Consented Read-Only Workspace View.
 *
 * - Rejects non-platform admins with 403 Forbidden.
 * - Re-validates `revoked_at IS NULL AND expires_at > now()` on every request (returns 403 when expired/revoked).
 * - Blocks all mutations (POST, PUT, PATCH, DELETE) with 403 Forbidden.
 * - Masks sensitive fields / secrets / invite tokens in responses.
 */
export function supportInspectionMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const rawHeader = req.headers['x-support-business-id'];
  const headerBizId =
    typeof rawHeader === 'string'
      ? rawHeader.trim()
      : Array.isArray(rawHeader)
        ? String(rawHeader[0] || '').trim()
        : '';

  if (!headerBizId) {
    next();
    return;
  }

  // Admin management, public health, and platform-notice endpoints do not enter tenant support mode.
  if (
    req.path.startsWith('/admin') ||
    req.path === '/health' ||
    req.path === '/' ||
    req.path === '/platform-notice'
  ) {
    next();
    return;
  }

  void requireAuth(req, res, async () => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({
        success: false,
        error: { message: 'Authentication required.', code: 'UNAUTHORIZED' },
      });
      return;
    }

    if (!UUID_REGEX.test(headerBizId)) {
      res.status(400).json({
        success: false,
        error: { message: 'Invalid X-Support-Business-Id header.', code: 'VALIDATION_ERROR' },
      });
      return;
    }

    try {
      const admin = await fetchActivePlatformAdmin(userId);
      if (!admin) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Platform operator access required for consented support inspection.',
            code: 'PLATFORM_ADMIN_REQUIRED',
          },
        });
        return;
      }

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
        .eq('business_id', headerBizId)
        .is('revoked_at', null)
        .gt('expires_at', nowIso)
        .order('expires_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error || !grant) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Active Business Owner support consent is missing, expired, or revoked.',
            code: 'SUPPORT_CONSENT_REQUIRED',
          },
        });
        return;
      }

      req.isSupportInspection = true;
      req.supportBusinessId = headerBizId;
      req.supportConsentGrantId = grant.id;
      req.supportConsentExpiresAt = grant.expires_at;
      req.platformAdmin = admin;

      const method = req.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        res.status(403).json({
          success: false,
          error: {
            message: 'Read-only support mode: modifications are blocked',
            code: 'SUPPORT_INSPECTION_READ_ONLY',
          },
        });
        return;
      }

      // Wrap res.json to sanitize sensitive tokens, hashes, or invite URLs on all support responses
      const originalJson = res.json.bind(res);
      res.json = ((payload: unknown) => {
        return originalJson(maskSupportSensitiveData(payload));
      }) as typeof res.json;

      supportContextStorage.run(
        {
          isSupportInspection: true,
          businessId: headerBizId,
          grantId: grant.id,
          expiresAt: grant.expires_at,
          adminId: admin.id,
          adminUserId: admin.userId,
          adminRole: admin.role,
        },
        () => {
          next();
        }
      );
    } catch (err) {
      console.error('[Support Inspection Middleware] Failed:', err);
      res.status(500).json({
        success: false,
        error: { message: 'Failed to verify support inspection session.', code: 'SUPPORT_INSPECTION_ERROR' },
      });
    }
  });
}
