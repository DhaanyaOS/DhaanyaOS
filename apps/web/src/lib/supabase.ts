import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { clearQueryCache } from './queryCache';
import { clearSupportSession } from './supportMode';

function sanitizeSupabaseUrl(url?: string): string {
  if (!url) return '';
  return url.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}

const rawUrl = import.meta.env.VITE_SUPABASE_URL;
const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const supabaseUrl = sanitizeSupabaseUrl(rawUrl);
const supabaseAnonKey = rawAnonKey ? rawAnonKey.trim() : '';

export const isSupabaseConfigured: boolean = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('placeholder') &&
    !supabaseAnonKey.includes('placeholder')
);

if (!isSupabaseConfigured) {
  console.warn(
    '[DhaanyaOS Auth] Supabase configuration is missing or using placeholder values. ' +
      'Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in apps/web/.env and restart the Vite dev server.'
  );
}

// Fallback to a valid URL structure so createClient doesn't throw during module parsing
const effectiveUrl = supabaseUrl || 'https://placeholder.supabase.co';
const effectiveKey = supabaseAnonKey || 'placeholder-anon-key';

export const supabase: SupabaseClient = createClient(effectiveUrl, effectiveKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const INVALID_AUTH_SESSION_REGEX =
  /auth session missing|invalid or expired authentication token|missing or malformed authorization header|empty authentication token|jwt expired|invalid jwt|refresh token/i;

type SessionInvalidatedListener = () => void;
const sessionInvalidatedListeners = new Set<SessionInvalidatedListener>();

/**
 * Subscribe to forced local session invalidation (e.g. when backend reports Auth session missing).
 */
export function onSessionInvalidated(listener: SessionInvalidatedListener): () => void {
  sessionInvalidatedListeners.add(listener);
  return () => {
    sessionInvalidatedListeners.delete(listener);
  };
}

/**
 * Checks whether an error message indicates a missing, expired, or revoked auth session.
 */
export function isInvalidAuthSessionError(message?: string | null): boolean {
  if (!message) return false;
  return INVALID_AUTH_SESSION_REGEX.test(message);
}

/**
 * Clears dead local auth tokens without failing on a missing server session and notifies AuthContext.
 */
export async function clearLocalAuthSession(): Promise<void> {
  clearSupportSession();
  clearQueryCache();
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Ignore storage/client signOut errors when clearing stale state
  } finally {
    for (const listener of sessionInvalidatedListeners) {
      listener();
    }
  }
}
