import { ErrorCode } from '../types/api.types';

export class AppError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public statusCode: number = 500,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(ErrorCode.VALIDATION_ERROR, message, 400, details);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(ErrorCode.SETTLEMENT_NOT_FOUND, message, 404);
    this.name = 'NotFoundError';
  }
}

export class GatewayError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(ErrorCode.GATEWAY_ERROR, message, 502, details);
    this.name = 'GatewayError';
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(ErrorCode.SETTLEMENT_IN_PROGRESS, message, 409, details);
    this.name = 'ConflictError';
  }
}
