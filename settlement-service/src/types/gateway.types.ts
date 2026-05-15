export interface CaptureRequest {
  preAuthId: string;
  amountCents: number;
  idempotencyKey: string;
}

export interface CaptureResponse {
  success: boolean;
  captureId?: string;
  preAuthId?: string;
  capturedAmountCents?: number;
  idempotent?: boolean;
  error?: string;
}
