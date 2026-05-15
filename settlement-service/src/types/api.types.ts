export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: ApiError;
  meta: ResponseMeta;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ResponseMeta {
  traceId: string;
  timestamp: string;
}

export enum ErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  SETTLEMENT_NOT_FOUND = 'SETTLEMENT_NOT_FOUND',
  SETTLEMENT_ALREADY_COMPLETED = 'SETTLEMENT_ALREADY_COMPLETED',
  SETTLEMENT_IN_PROGRESS = 'SETTLEMENT_IN_PROGRESS',
  GATEWAY_ERROR = 'GATEWAY_ERROR',
  GATEWAY_TIMEOUT = 'GATEWAY_TIMEOUT',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

export interface SettlementDto {
  settlementId: string;
  bookingId: string;
  userId: string;
  status: string;
  charges: {
    baseFareCents: number;
    overageChargeCents: number;
    lateFeeCents: number;
    totalAmountCents: number;
  };
  payment: {
    preAuthId: string;
    preAuthAmountCents: number;
    capturedAmountCents: number | null;
  };
  createdAt: string;
  updatedAt: string;
}
