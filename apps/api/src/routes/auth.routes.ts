import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth.js';

export const authRouter = Router();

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

