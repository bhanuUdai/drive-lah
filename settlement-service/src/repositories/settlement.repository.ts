import { query, queryOne } from '../db/pool';
import { Settlement, CreateSettlementInput, SettlementStatus } from '../types/settlement.types';
import { BookingCompletedEvent } from '../types/events.types';

interface SettlementRow {
  id: string;
  booking_id: string;
  user_id: string;
  base_fare_cents: number;
  overage_charge_cents: number;
  late_fee_cents: number;
  total_amount_cents: number;
  pre_auth_id: string;
  pre_auth_amount_cents: number;
  captured_amount_cents: number | null;
  idempotency_key: string;
  status: SettlementStatus;
  gateway_response: Record<string, unknown> | null;
  raw_event: BookingCompletedEvent;
  created_at: Date;
  updated_at: Date;
}

function rowToSettlement(row: SettlementRow): Settlement {
  return {
    id: row.id,
    bookingId: row.booking_id,
    userId: row.user_id,
    baseFareCents: row.base_fare_cents,
    overageChargeCents: row.overage_charge_cents,
    lateFeeCents: row.late_fee_cents,
    totalAmountCents: row.total_amount_cents,
    preAuthId: row.pre_auth_id,
    preAuthAmountCents: row.pre_auth_amount_cents,
    capturedAmountCents: row.captured_amount_cents,
    idempotencyKey: row.idempotency_key,
    status: row.status,
    gatewayResponse: row.gateway_response,
    rawEvent: row.raw_event,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SettlementRepository {
  async create(input: CreateSettlementInput): Promise<Settlement | null> {
    const sql = `
      INSERT INTO settlements (
        booking_id, user_id, base_fare_cents, overage_charge_cents,
        late_fee_cents, total_amount_cents, pre_auth_id, pre_auth_amount_cents,
        idempotency_key, status, raw_event
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10)
      ON CONFLICT (booking_id) DO NOTHING
      RETURNING *
    `;

    const params = [
      input.bookingId,
      input.userId,
      input.baseFareCents,
      input.overageChargeCents,
      input.lateFeeCents,
      input.totalAmountCents,
      input.preAuthId,
      input.preAuthAmountCents,
      input.idempotencyKey,
      JSON.stringify(input.rawEvent),
    ];

    const row = await queryOne<SettlementRow>(sql, params);
    return row ? rowToSettlement(row) : null;
  }

  async findByBookingId(bookingId: string): Promise<Settlement | null> {
    const sql = `SELECT * FROM settlements WHERE booking_id = $1`;
    const row = await queryOne<SettlementRow>(sql, [bookingId]);
    return row ? rowToSettlement(row) : null;
  }

  async findById(id: string): Promise<Settlement | null> {
    const sql = `SELECT * FROM settlements WHERE id = $1`;
    const row = await queryOne<SettlementRow>(sql, [id]);
    return row ? rowToSettlement(row) : null;
  }

  async updateCompleted(
    id: string,
    capturedAmountCents: number,
    gatewayResponse: Record<string, unknown>
  ): Promise<Settlement> {
    const sql = `
      UPDATE settlements
      SET status = 'completed',
          captured_amount_cents = $2,
          gateway_response = $3
      WHERE id = $1 AND status IN ('pending', 'failed')
      RETURNING *
    `;

    const row = await queryOne<SettlementRow>(sql, [
      id,
      capturedAmountCents,
      JSON.stringify(gatewayResponse),
    ]);

    if (!row) {
      throw new Error(`Settlement ${id} not found or already completed`);
    }

    return rowToSettlement(row);
  }

  async updateFailed(
    id: string,
    gatewayResponse: Record<string, unknown>
  ): Promise<Settlement> {
    const sql = `
      UPDATE settlements
      SET status = 'failed',
          gateway_response = $2
      WHERE id = $1 AND status = 'pending'
      RETURNING *
    `;

    const row = await queryOne<SettlementRow>(sql, [
      id,
      JSON.stringify(gatewayResponse),
    ]);

    if (!row) {
      throw new Error(`Settlement ${id} not found or not in pending state`);
    }

    return rowToSettlement(row);
  }
}

export const settlementRepository = new SettlementRepository();
