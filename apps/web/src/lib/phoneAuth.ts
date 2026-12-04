/**
 * Normalizes a mobile number string into canonical digits (defaulting 10-digit Indian numbers to 91 prefix).
 * Matches the backend phone-to-auth-identity mapping in apps/api/src/routes/invitation.routes.ts.
 */
export function normalizePhoneDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * Validates that a phone string contains 10 to 15 digits (optional +, spaces, dashes).
 */
export function isValidMobileNumber(rawPhone: string): boolean {
  const cleaned = rawPhone.trim().replace(/[\s\-()]/g, '');
  return /^\+?[0-9]{10,15}$/.test(cleaned);
}

/**
 * Deterministic internal Supabase Auth email identifier for employees logging in with phone + password
 * without requiring Supabase Phone Auth or SMS OTP verification.
 */
export function buildEmployeeAuthEmail(rawPhone: string): string {
  const digits = normalizePhoneDigits(rawPhone);
  return `emp.${digits}@auth.dhaanyaos.internal`;
}
