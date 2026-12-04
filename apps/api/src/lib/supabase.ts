import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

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

/**
 * Creates a scoped Supabase client authenticated as the end user using their JWT access token.
 * This ensures that PostgREST and PostgreSQL functions (RPCs) execute in the context of auth.uid().
 * Uses the anon/publishable key with the user's Bearer token. Does NOT use the service role key.
 */
export function createUserSupabaseClient(token: string): SupabaseClient {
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
