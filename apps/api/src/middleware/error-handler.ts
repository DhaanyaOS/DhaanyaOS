import { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const error = err instanceof Error ? err : new Error(String(err));
  const statusCode = res.statusCode !== 200 ? res.statusCode : 500;

  console.error(`[Error] ${error.message}`, error.stack);

  res.status(statusCode).json({
    success: false,
    error: {
      message: error.message || 'Internal server error',
      code: statusCode === 500 ? 'INTERNAL_SERVER_ERROR' : 'REQUEST_ERROR',
      ...(env.NODE_ENV === 'development' && { stack: error.stack }),
    },
  });
}

