import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { getActiveSupportContext } from './support-context.js';
import { runSupportReadOnlyRpc } from './support-rpc-shim.js';

function sanitizeSupabaseUrl(url: string): string {
  return url.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '');
}

const cleanedUrl = sanitizeSupabaseUrl(env.SUPABASE_URL);

export const isSupabaseConfigured =
  Boolean(cleanedUrl && env.SUPABASE_ANON_KEY) &&
  !cleanedUrl.includes('placeholder') &&
  !env.SUPABASE_ANON_KEY.includes('placeholder');

export const supabase: SupabaseClient = createClient(
  cleanedUrl,
  env.SUPABASE_ANON_KEY.trim(),
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }
);

function createReadOnlySupportClient(): SupabaseClient {
  return new Proxy(supabaseAdmin, {
    get(target, prop, receiver) {
      if (prop === 'from') {
        return (table: string) => {
          const builder = target.from(table);
          return new Proxy(builder, {
            get(bTarget, bProp, bReceiver) {
              if (
                bProp === 'insert' ||
                bProp === 'update' ||
                bProp === 'upsert' ||
                bProp === 'delete'
              ) {
                return () => {
                  throw new Error('Read-only support mode: modifications are blocked');
                };
              }
              const val = Reflect.get(bTarget, bProp, bReceiver);
              return typeof val === 'function' ? val.bind(bTarget) : val;
            },
          });
        };
      }

      if (prop === 'rpc') {
        return (fnName: string, args?: Record<string, unknown>) => {
          const activeCtx = getActiveSupportContext();
          if (!activeCtx) {
            throw new Error('Support inspection context missing during read-only RPC.');
          }
          return runSupportReadOnlyRpc(target, activeCtx, fnName, args);
        };
      }

      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * Creates a scoped Supabase client authenticated as the end user using their JWT access token.
 * When executed inside a verified Consented Support Inspection context, returns a hard read-only
 * client scoped to the consented tenant workspace.
 */
export function createUserSupabaseClient(token: string): SupabaseClient {
  if (getActiveSupportContext()) {
    return createReadOnlySupportClient();
  }

  return createClient(cleanedUrl, env.SUPABASE_ANON_KEY.trim(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

/**
 * Server-side Supabase admin client using the service-role key.
 * Bypasses RLS — use strictly on the backend for privileged operations
 * (such as storing invitation token hashes) and never expose to the frontend.
 */
export const supabaseAdmin: SupabaseClient = createClient(
  cleanedUrl,
  env.SUPABASE_SERVICE_ROLE_KEY.trim(),
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }
);
