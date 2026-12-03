import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { createUserSupabaseClient } from '../lib/supabase.js';

export const authRouter = Router();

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
