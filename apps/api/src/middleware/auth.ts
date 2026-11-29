import { Request, Response, NextFunction } from 'express';
import { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.js';

export interface AuthenticatedUser {
  id: string;
  email: string | undefined;
  rawUser?: User;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      token?: string;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Missing or malformed Authorization header. Expected Bearer token.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  const token = authHeader.substring(7).trim();

  if (!token) {
    res.status(401).json({
      success: false,
      error: {
        message: 'Empty authentication token provided.',
        code: 'UNAUTHORIZED',
      },
    });
    return;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      res.status(401).json({
        success: false,
        error: {
          message: error?.message || 'Invalid or expired authentication token.',
          code: 'UNAUTHORIZED',
        },
      });
      return;
    }

    // Attach verified user identity and raw Bearer token from Supabase Auth
    req.user = {
      id: data.user.id,
      email: data.user.email,
      rawUser: data.user,
    };
    req.token = token;

    next();
  } catch (err) {
    console.error('[Auth Middleware] Verification error:', err);
    res.status(401).json({
      success: false,
      error: {
        message: 'Authentication verification failed.',
        code: 'UNAUTHORIZED',
      },
    });
  }
}

