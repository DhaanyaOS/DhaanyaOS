import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient, supabase, supabaseAdmin } from '../lib/supabase.js';

export const authRouter = Router();

const verifyOnboardingCodeSchema = z.object({
  code: z.string().trim().min(2, 'Please enter a valid onboarding invite code.').max(64),
});

const registerAccountSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  email: z.string().trim().email('Valid email address is required.').max(200),
  password: z.string().min(6, 'Password must be at least 6 characters long.').max(128),
  onboardingCode: z.string().trim().max(64).optional(),
});

async function validateActiveOnboardingCode(rawCode: string): Promise<
  | {
      valid: true;
      code: string;
      label: string | null;
      remainingUses: number;
    }
  | { valid: false; message: string }
> {
  const normalizedCode = rawCode.trim().toUpperCase();
  if (!normalizedCode) {
    return { valid: false, message: 'Please enter an onboarding invite code.' };
  }

  const { data: codeRow, error } = await supabaseAdmin
    .from('business_onboarding_codes')
    .select('id, code, label, uses_count, max_uses, expires_at, is_active')
    .eq('code', normalizedCode)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !codeRow) {
    return {
      valid: false,
      message: 'This invite code was not found or has been deactivated.',
    };
  }

  const isExpired = Boolean(
    codeRow.expires_at && new Date(codeRow.expires_at).getTime() <= Date.now()
  );
  if (isExpired) {
    return {
      valid: false,
      message: 'This invite code has expired. Request a new code from DhaanyaOS support.',
    };
  }

  if (codeRow.uses_count >= codeRow.max_uses) {
    return {
      valid: false,
      message: 'This invite code has already reached its maximum usage limit.',
    };
  }

  return {
    valid: true,
    code: codeRow.code,
    label: codeRow.label ?? null,
    remainingUses: Math.max(0, codeRow.max_uses - codeRow.uses_count),
  };
}

/**
 * POST /api/auth/verify-onboarding-code
 * Public check allowing users with an admin-issued invite code to verify it before registering
 * when invite-code onboarding (`requireCode === true`) is active.
 */
authRouter.post('/verify-onboarding-code', async (req: Request, res: Response): Promise<void> => {
  const parsed = verifyOnboardingCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        message: parsed.error.issues[0]?.message || 'Invalid onboarding invite code format.',
        code: 'VALIDATION_ERROR',
      },
    });
    return;
  }

  try {
    const { data: gateSetting } = await supabaseAdmin
      .from('platform_settings')
      .select('value_json')
      .eq('key', 'onboarding_gate')
      .maybeSingle();

    const gateVal = (gateSetting?.value_json || {}) as {
      requireCode?: boolean;
      publicRegistrationEnabled?: boolean;
    };

    if (gateVal.publicRegistrationEnabled === false && !gateVal.requireCode) {
      res.status(403).json({
        success: false,
        error: {
          message: 'Account registration is currently disabled by the platform administrator.',
          code: 'PUBLIC_REGISTRATION_DISABLED',
        },
      });
      return;
    }

    const check = await validateActiveOnboardingCode(parsed.data.code);
    if (!check.valid) {
      res.status(403).json({
        success: false,
        error: {
          message: check.message,
          code: 'INVALID_ONBOARDING_CODE',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        valid: true,
        code: check.code,
        label: check.label,
        remainingUses: check.remainingUses,
      },
    });
  } catch (err) {
    console.error('[Auth Verify Code] Unexpected error:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Failed to verify invite code.', code: 'INTERNAL_ERROR' },
    });
  }
});

/**
 * POST /api/auth/register
 * Gatekept public account registration. When `publicRegistrationEnabled === false`,
 * requires a verified active `onboardingCode` from business_onboarding_codes.
 */
authRouter.post('/register', async (req: Request, res: Response): Promise<void> => {
  const parsed = registerAccountSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: {
        message: parsed.error.issues[0]?.message || 'Invalid registration details.',
        code: 'VALIDATION_ERROR',
      },
    });
    return;
  }

  try {
    const { data: gateSetting } = await supabaseAdmin
      .from('platform_settings')
      .select('value_json')
      .eq('key', 'onboarding_gate')
      .maybeSingle();

    const gateVal = (gateSetting?.value_json || {}) as {
      requireCode?: boolean;
      publicRegistrationEnabled?: boolean;
    };
    let verifiedInviteCode: string | null = null;

    if (gateVal.publicRegistrationEnabled === false) {
      if (!gateVal.requireCode) {
        res.status(403).json({
          success: false,
          error: {
            message: 'Account registration is currently disabled by the platform administrator.',
            code: 'PUBLIC_REGISTRATION_DISABLED',
          },
        });
        return;
      }

      const suppliedCode = (parsed.data.onboardingCode || '').trim();
      if (!suppliedCode) {
        res.status(403).json({
          success: false,
          error: {
            message:
              'Public registration is disabled. Please verify an active invite code to create an account.',
            code: 'PUBLIC_REGISTRATION_DISABLED',
          },
        });
        return;
      }

      const check = await validateActiveOnboardingCode(suppliedCode);
      if (!check.valid) {
        res.status(403).json({
          success: false,
          error: {
            message: check.message,
            code: 'INVALID_ONBOARDING_CODE',
          },
        });
        return;
      }
      verifiedInviteCode = check.code;
    } else if (parsed.data.onboardingCode?.trim()) {
      const check = await validateActiveOnboardingCode(parsed.data.onboardingCode);
      if (check.valid) {
        verifiedInviteCode = check.code;
      }
    }

    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: {
          full_name: parsed.data.fullName,
          ...(verifiedInviteCode ? { onboarding_code: verifiedInviteCode } : {}),
        },
      },
    });

    if (error) {
      const msg = error.message || 'Registration failed.';
      const status = msg.toLowerCase().includes('rate limit') ? 429 : 400;
      res.status(status).json({
        success: false,
        error: { message: msg, code: 'REGISTRATION_FAILED' },
      });
      return;
    }

    res.status(201).json({
      success: true,
      data: {
        user: data.user ?? null,
        session: data.session ?? null,
      },
    });
  } catch (err) {
    console.error('[Auth Register] Unexpected error:', err);
    res.status(500).json({
      success: false,
      error: { message: 'Internal server error during registration.', code: 'INTERNAL_ERROR' },
    });
  }
});

const languagePreferenceSchema = z.object({
  preferredLanguage: z.enum(['en', 'hi', 'mr'], {
    errorMap: () => ({
      message: 'Invalid language. Must be en, hi, or mr.',
    }),
  }),
});

authRouter.get('/me', requireAuth, (req: Request, res: Response) => {
  // req.user is guaranteed by requireAuth
  res.status(200).json({
    success: true,
    user: {
      id: req.user!.id,
      email: req.user!.email || null,
    },
  });
});

/**
 * GET /api/auth/preferences
 * Reads the authenticated user's explicit preferred_language from public.user_profiles under RLS.
 */
authRouter.get('/preferences', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  if (!token) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication token missing.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  try {
    const userClient = createUserSupabaseClient(token);
    const { data, error } = await userClient
      .from('user_profiles')
      .select('id, preferred_language')
      .eq('id', req.user!.id)
      .maybeSingle();

    if (error) {
      console.error('[Auth Preferences] Error reading user_profiles:', error);
      res.status(error.code === '42501' ? 403 : 500).json({
        success: false,
        error: {
          message: error.message || 'Failed to load user preferences.',
          code: error.code || 'PREFERENCES_FETCH_FAILED',
        },
      });
      return;
    }

    const lang = data?.preferred_language;
    const preferredLanguage = lang === 'en' || lang === 'hi' || lang === 'mr' ? lang : null;

    res.status(200).json({
      success: true,
      data: {
        preferredLanguage,
      },
    });
  } catch (err) {
    console.error('[Auth Preferences] Unexpected error reading preferences:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error loading user preferences.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});

/**
 * PATCH /api/auth/preferences
 * Persists the authenticated user's explicit preferred_language in public.user_profiles under RLS.
 */
authRouter.patch('/preferences', requireAuth, async (req: Request, res: Response): Promise<void> => {
  const token = req.token;
  if (!token) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication token missing.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  const parsed = languagePreferenceSchema.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    res.status(400).json({
      success: false,
      error: {
        message: issue?.message || 'Invalid language preference.',
        code: 'VALIDATION_ERROR',
      },
    });
    return;
  }

  const { preferredLanguage } = parsed.data;

  try {
    const userClient = createUserSupabaseClient(token);
    const { data, error } = await userClient
      .from('user_profiles')
      .update({ preferred_language: preferredLanguage })
      .eq('id', req.user!.id)
      .select('id, preferred_language')
      .maybeSingle();

    if (error) {
      console.error('[Auth Preferences] Error updating user_profiles:', error);
      res.status(error.code === '42501' ? 403 : 400).json({
        success: false,
        error: {
          message: error.message || 'Failed to save language preference.',
          code: error.code || 'PREFERENCES_UPDATE_FAILED',
        },
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        preferredLanguage: data?.preferred_language ?? preferredLanguage,
      },
    });
  } catch (err) {
    console.error('[Auth Preferences] Unexpected error updating preferences:', err);
    res.status(500).json({
      success: false,
      error: {
        message: 'Internal server error saving language preference.',
        code: 'INTERNAL_ERROR',
      },
    });
  }
});
