import { logger } from '../utils/logger';
import { GatewayError, ConflictError } from '../utils/errors';
import { BookingCompletedEvent } from '../types/events.types';
import { Settlement } from '../types/settlement.types';
import { settlementRepository, SettlementRepository } from '../repositories/settlement.repository';
import { calculateCharge } from './charge.service';
import { gatewayService, GatewayService } from './gateway.service';

export interface ProcessResult {
  settlement: Settlement;
  isNew: boolean;
}

export class SettlementService {
  constructor(
    private repository: SettlementRepository = settlementRepository,
    private gateway: GatewayService = gatewayService
  ) {}

  async processBookingCompleted(
    event: BookingCompletedEvent,
    traceId: string,
    forceFailure: boolean = false
  ): Promise<ProcessResult> {
    logger.info(
      { traceId, bookingId: event.bookingId, userId: event.userId },
      'Processing booking completed event'
    );

    const existing = await this.repository.findByBookingId(event.bookingId);
    if (existing && existing.status === 'completed') {
      logger.info(
        { traceId, bookingId: event.bookingId, settlementId: existing.id },
        'Settlement already completed, returning existing'
      );
      return { settlement: existing, isNew: false };
    }

    const charges = calculateCharge({
      baseFareCents: event.baseFareCents,
      includedUnits: event.includedUnits,
      actualUnits: event.actualUnits,
      scheduledEnd: new Date(event.scheduledEnd),
      actualEnd: new Date(event.actualEnd),
    });

    logger.info(
      {
        traceId,
        bookingId: event.bookingId,
        baseFareCents: charges.baseFareCents,
        overageChargeCents: charges.overageChargeCents,
        lateFeeCents: charges.lateFeeCents,
        totalAmountCents: charges.totalAmountCents,
      },
      'Charge calculated'
    );

    const idempotencyKey = `settlement_${event.bookingId}`;
    let settlement: Settlement;

    if (existing && existing.status === 'failed') {
      logger.info(
        { traceId, bookingId: event.bookingId, settlementId: existing.id },
        'Re-attempting previously failed settlement'
      );
      settlement = existing;
    } else {
      const created = await this.repository.create({
        bookingId: event.bookingId,
        userId: event.userId,
        ...charges,
        preAuthId: event.preAuthId,
        preAuthAmountCents: event.preAuthAmountCents,
        idempotencyKey,
        rawEvent: event,
      });

      if (!created) {
        // Another request created the settlement concurrently
        const conflicted = await this.repository.findByBookingId(event.bookingId);
        
        if (conflicted?.status === 'completed') {
          // The other request finished successfully - return it
          logger.info(
            { traceId, bookingId: event.bookingId, settlementId: conflicted.id },
            'Settlement completed by concurrent request, returning existing'
          );
          return { settlement: conflicted, isNew: false };
        }
        
        // Settlement is still being processed by another request
        logger.warn(
          { traceId, bookingId: event.bookingId },
          'Settlement in progress by concurrent request'
        );
        throw new ConflictError(
          'Settlement for this booking is currently being processed. Please retry.',
          { bookingId: event.bookingId }
        );
      }

      settlement = created;
      logger.info(
        { traceId, bookingId: event.bookingId, settlementId: settlement.id },
        'Settlement record created'
      );
    }

    try {
      const gatewayResponse = await this.gateway.capture(
        {
          preAuthId: event.preAuthId,
          amountCents: charges.totalAmountCents,
          idempotencyKey,
        },
        traceId,
        forceFailure
      );

      const completed = await this.repository.updateCompleted(
        settlement.id,
        charges.totalAmountCents,
        gatewayResponse as unknown as Record<string, unknown>
      );

      logger.info(
        { traceId, bookingId: event.bookingId, settlementId: settlement.id },
        'Settlement completed successfully'
      );

      return { settlement: completed, isNew: !existing };
    } catch (error) {
      if (error instanceof GatewayError) {
        const failed = await this.repository.updateFailed(settlement.id, {
          error: error.message,
          details: error.details,
        });

        logger.error(
          { traceId, bookingId: event.bookingId, settlementId: settlement.id, error: error.message },
          'Settlement failed after gateway retries'
        );

        throw error;
      }

      throw error;
    }
  }

  async getSettlement(bookingId: string): Promise<Settlement | null> {
    return this.repository.findByBookingId(bookingId);
  }
}

export const settlementService = new SettlementService();
