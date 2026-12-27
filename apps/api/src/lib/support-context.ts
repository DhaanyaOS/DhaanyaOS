import { AsyncLocalStorage } from 'node:async_hooks';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PlatformAdminRole } from '../middleware/platform-admin.js';

export function isSupportConsentFlagEnabled(valueJson: unknown): boolean {
  if (!valueJson || typeof valueJson !== 'object') {
    return true;
  }
  const flag = (valueJson as { supportConsentToggle?: unknown }).supportConsentToggle;
  return flag !== false;
}

export async function isSupportConsentGloballyEnabled(adminClient: SupabaseClient): Promise<boolean> {
  const { data } = await adminClient
    .from('platform_settings')
    .select('value_json')
    .eq('key', 'global_feature_flags')
    .maybeSingle();

  return isSupportConsentFlagEnabled(data?.value_json);
}

export interface SupportInspectionStore {
  isSupportInspection: true;
  businessId: string;
  grantId: string;
  expiresAt: string;
  adminId: string;
  adminUserId: string;
  adminRole: PlatformAdminRole;
}

export const supportContextStorage = new AsyncLocalStorage<SupportInspectionStore>();

export function getActiveSupportContext(): SupportInspectionStore | undefined {
  return supportContextStorage.getStore();
}

export function formatIstTimestamp(input?: Date | string): string {
  const date = input ? new Date(input) : new Date();
  return `${date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium',
  })} IST`;
}

const SENSITIVE_KEY_PATTERN =
  /^(password|password_hash|pin|pin_hash|token_hash|raw_token|invite_token|invitation_url|whatsapp_url|secret|client_secret|access_token|refresh_token|authorization)$/i;
const SENSITIVE_SUFFIX_PATTERN = /(_token_hash|_pin_hash|_password_hash|_secret|_token)$/i;
const JWT_IN_TEXT_REGEX = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_REGEX = /\bBearer\s+[A-Za-z0-9._\-+/=]{12,}/gi;
const INVITE_URL_TOKEN_REGEX = /([?&](?:token|code)=)[^&\s]+/gi;

function maskStringSecrets(raw: string): string {
  return raw
    .replace(BEARER_REGEX, 'Bearer [REDACTED]')
    .replace(JWT_IN_TEXT_REGEX, '[REDACTED_JWT]')
    .replace(INVITE_URL_TOKEN_REGEX, '$1[REDACTED]');
}

/**
 * Recursively strips/masks raw auth tokens, password/PIN hashes, and invite secrets
 * from any API JSON response returned during a consented support inspection session.
 */
export function maskSupportSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return maskStringSecrets(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskSupportSensitiveData(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (
        (SENSITIVE_KEY_PATTERN.test(k) || SENSITIVE_SUFFIX_PATTERN.test(k)) &&
        v !== null &&
        v !== undefined
      ) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = maskSupportSensitiveData(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}
