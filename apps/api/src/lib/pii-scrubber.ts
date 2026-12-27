/**
 * PII & secret scrubber for diagnostic logs, feedback reports, scheduler errors,
 * and audit metadata under India's IT Act (SPDI Rules) & DPDP Act data minimization.
 */

const SENSITIVE_KEY_PATTERN =
  /^(password|passcode|token|access_token|refresh_token|secret|api_?key|authorization|cookie|set-cookie|service_role)$/i;

const CONTACT_KEY_PATTERN = /^(phone|mobile|phone_number|contact_number|email)$/i;

function maskEmail(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 0) return '[REDACTED_EMAIL]';
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  return `${local[0]}***@${domain}`;
}

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return raw;
  const tail = digits.slice(-4);
  return `[PHONE:**${tail}]`;
}

/**
 * Scrubs Bearer JWTs, passwords/secrets, emails, and Indian/international mobile numbers
 * from diagnostic text before storing or displaying to support operators.
 */
export function scrubPii(input: string | null | undefined, maxLength = 2000): string {
  if (!input) return '';
  let text = String(input);

  // 1. Strip Bearer / JWT tokens
  text = text.replace(/Bearer\s+[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_.+/=]*/gi, 'Bearer [REDACTED_JWT]');
  text = text.replace(/\beyJ[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_=]+\.[A-Za-z0-9\-_.+/=]*/g, '[REDACTED_JWT]');

  // 2. Strip key=value or "key":"value" secrets
  text = text.replace(
    /((?:password|secret|apikey|api_key|service_role_key|token|authorization)\s*[:=]\s*["']?)([^"'\s,;}\]]+)/gi,
    '$1[REDACTED]'
  );

  // 3. Mask email addresses
  text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (match) => maskEmail(match));

  // 4. Mask 10-15 digit phone numbers (preserving UUIDs by avoiding hyphenated hex segments)
  text = text.replace(/(?<!\w)(?:\+91[\s-]?)?[6-9]\d{9}(?!\w)/g, (match) => maskPhone(match));
  text = text.replace(/(?<!\w)\+\d{1,3}[\s-]?\d{7,12}(?!\w)/g, (match) => maskPhone(match));

  if (text.length > maxLength) {
    return `${text.slice(0, maxLength)}...[truncated]`;
  }
  return text;
}

/**
 * Recursively scrubs PII and secrets inside structured audit diffs and metadata objects.
 */
export function scrubJsonPii(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[TRUNCATED]';

  if (typeof value === 'string') {
    return scrubPii(value, 600);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => scrubJsonPii(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else if (CONTACT_KEY_PATTERN.test(key) && typeof val === 'string') {
        out[key] = val.includes('@') ? maskEmail(val) : maskPhone(val);
      } else {
        out[key] = scrubJsonPii(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}
