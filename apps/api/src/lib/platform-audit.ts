import { Request } from 'express';
import { supabaseAdmin } from './supabase.js';
import { scrubJsonPii, scrubPii } from './pii-scrubber.js';

export interface PlatformAuditInput {
  action: string;
  targetType: string;
  targetId?: string | null;
  targetBusinessId?: string | null;
  reason?: string | null;
  diffJson?: unknown;
  strict?: boolean;
}

export function extractClientIp(req: Request): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 128);
  }
  if (Array.isArray(forwarded) && forwarded[0]) {
    return forwarded[0].trim().slice(0, 128);
  }
  return req.ip ? req.ip.slice(0, 128) : null;
}

/**
 * Appends an immutable, DPDP Rule 6 (365-day locked) entry to platform_admin_audit_logs.
 */
export async function recordPlatformAudit(
  req: Request,
  input: PlatformAuditInput
): Promise<void> {
  const actor = req.platformAdmin;
  const actorUserId = actor?.userId || req.user?.id;
  const actorRole = actor?.role;

  if (!actorUserId || !actorRole) {
    if (input.strict) {
      throw new Error('Cannot record platform audit log without verified platformAdmin context.');
    }
    return;
  }

  const sanitizedDiff =
    input.diffJson !== undefined ? scrubJsonPii(input.diffJson) : null;
  const userAgent =
    typeof req.headers['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 300)
      : null;

  const { error } = await supabaseAdmin.from('platform_admin_audit_logs').insert({
    actor_user_id: actorUserId,
    actor_role: actorRole,
    action: input.action,
    target_type: input.targetType,
    target_id: input.targetId ?? null,
    target_business_id: input.targetBusinessId ?? null,
    reason: input.reason ? scrubPii(input.reason, 500) : null,
    diff_json: sanitizedDiff,
    ip_address: extractClientIp(req),
    user_agent: userAgent,
  });

  if (error) {
    console.error('[Platform Audit] Failed to persist audit log:', error.message);
    if (input.strict) {
      throw new Error(`Audit logging failed: ${error.message}`);
    }
  }
}

export interface PlatformErrorInput {
  source: 'API' | 'WEB' | 'SCHEDULER';
  route?: string | null;
  errorCode?: string | null;
  message: string;
  businessId?: string | null;
  appVersion?: string | null;
}

/**
 * Persists a PII-scrubbed diagnostic error entry for admin observability.
 */
export async function recordPlatformError(input: PlatformErrorInput): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('platform_error_logs').insert({
      source: input.source,
      route: input.route ? scrubPii(input.route, 240) : null,
      error_code: input.errorCode ? String(input.errorCode).slice(0, 80) : null,
      sanitized_message: scrubPii(input.message, 1500),
      business_id: input.businessId ?? null,
      app_version: input.appVersion ? String(input.appVersion).slice(0, 40) : null,
    });
    if (error) {
      console.warn('[Platform Error Log] Could not record error:', error.message);
    }
  } catch (err) {
    console.warn('[Platform Error Log] Unexpected error:', err);
  }
}
