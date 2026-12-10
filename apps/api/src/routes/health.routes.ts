import { Router, Request, Response } from 'express';

export const healthRouter = Router();

/**
 * Shared status response handler for root and health endpoints.
 */
function sendApiStatus(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    message: 'DhaanyaOS API is running',
    healthEndpoint: '/api/health',
    timestamp: new Date().toISOString(),
  });
}

healthRouter.get('/', sendApiStatus);
healthRouter.get('/health', sendApiStatus);

