import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { AppError } from '../utils/errors';
import { ApiResponse, ErrorCode } from '../types/api.types';

export function errorHandlerMiddleware(
  error: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const traceId = req.traceId || 'unknown';

  logger.error(
    { traceId, error: error.message, stack: error.stack, name: error.name },
    'Error handling request'
  );

  if (error instanceof AppError) {
    const response: ApiResponse<null> = {
      success: false,
      error: {
        code: error.code,
        message: error.message,
        details: error.details,
      },
      meta: {
        traceId,
        timestamp: new Date().toISOString(),
      },
    };

    res.status(error.statusCode).json(response);
    return;
  }

  const response: ApiResponse<null> = {
    success: false,
    error: {
      code: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred',
    },
    meta: {
      traceId,
      timestamp: new Date().toISOString(),
    },
  };

  res.status(500).json(response);
}
