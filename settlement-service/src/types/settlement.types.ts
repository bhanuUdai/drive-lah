import { BookingCompletedEvent } from './events.types';

export type SettlementStatus = 'pending' | 'completed' | 'failed';

export interface Settlement {
  id: string;
  bookingId: string;
  userId: string;
  baseFareCents: number;
  overageChargeCents: number;
  lateFeeCents: number;
  totalAmountCents: number;
  preAuthId: string;
  preAuthAmountCents: number;
  capturedAmountCents: number | null;
  idempotencyKey: string;
  status: SettlementStatus;
  gatewayResponse: Record<string, unknown> | null;
  rawEvent: BookingCompletedEvent;
  createdAt: Date;
  updatedAt: Date;
}

export interface ChargeBreakdown {
  baseFareCents: number;
  overageChargeCents: number;
  lateFeeCents: number;
  totalAmountCents: number;
}

export interface CreateSettlementInput {
  bookingId: string;
  userId: string;
  baseFareCents: number;
  overageChargeCents: number;
  lateFeeCents: number;
  totalAmountCents: number;
  preAuthId: string;
  preAuthAmountCents: number;
  idempotencyKey: string;
  rawEvent: BookingCompletedEvent;
}
