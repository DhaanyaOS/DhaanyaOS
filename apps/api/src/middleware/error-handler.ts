import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { recordPlatformError } from '../lib/platform-audit.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const error = err instanceof Error ? err : new Error(String(err));
  const statusCode = res.statusCode !== 200 ? res.statusCode : 500;

  console.error(`[Error] ${error.message}`, error.stack);

  if (statusCode >= 500) {
    void recordPlatformError({
      source: 'API',
      route: req.originalUrl,
      errorCode: 'INTERNAL_SERVER_ERROR',
      message: error.stack || error.message,
    });
  }

  res.status(statusCode).json({
    success: false,
    error: {
      message: error.message || 'Internal server error',
      code: statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
      ...(env.NODE_ENV === 'development' && { stack: error.stack }),
    },
  });
}

