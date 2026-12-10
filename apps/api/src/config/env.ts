import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

const envSchema = z.object({
  PORT: z
    .string()
    .default('4000')
    .transform((val) => parseInt(val, 10))
    .refine((val) => !isNaN(val) && val > 0 && val < 65536, {
      message: 'PORT must be a valid port number between 1 and 65535',
    }),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  WEB_ORIGIN: z
    .string()
    .default('http://localhost:5173'),
  SUPABASE_URL: z
    .string()
    .min(1, 'SUPABASE_URL is required')
    .default('https://placeholder.supabase.co'),
  SUPABASE_ANON_KEY: z
    .string()
    .min(1, 'SUPABASE_ANON_KEY is required')
    .default('placeholder-anon-key'),
  SUPABASE_SERVICE_ROLE_KEY: z
    .string({ required_error: 'SUPABASE_SERVICE_ROLE_KEY is required' })
    .trim()
    .min(1, 'SUPABASE_SERVICE_ROLE_KEY is required'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:');
  console.error(JSON.stringify(parsed.error.format(), null, 2));
  process.exit(1);
}

export const env = parsed.data;

const DEV_TUNNEL_ORIGIN_REGEX = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i;

/**
 * Parse comma-separated WEB_ORIGIN entries into normalized origin strings.
 */
export function getAllowedOrigins(): string[] {
  return env.WEB_ORIGIN.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Checks whether an origin is permitted by WEB_ORIGIN (or a Cloudflare quick tunnel in development).
 */
export function isAllowedOrigin(origin?: string): boolean {
  if (!origin) return false;
  const normalized = origin.trim().replace(/\/+$/, '');
  if (getAllowedOrigins().includes(normalized)) {
    return true;
  }
  return env.NODE_ENV === 'development' && DEV_TUNNEL_ORIGIN_REGEX.test(normalized);
}

/**
 * Pick the active web origin for generating absolute links (matching the request origin if allowed).
 */
export function resolveWebOrigin(requestOrigin?: string): string {
  const allowed = getAllowedOrigins();
  const normalizedRequest = requestOrigin?.trim().replace(/\/+$/, '');
  if (normalizedRequest && isAllowedOrigin(normalizedRequest)) {
    return normalizedRequest;
  }
  return allowed[0] || 'http://localhost:5173';
}
