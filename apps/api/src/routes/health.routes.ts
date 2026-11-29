import { Router, Request, Response } from 'express';

export const healthRouter = Router();

healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: 'DhaanyaOS API is running',
    timestamp: new Date().toISOString(),
  });
});

