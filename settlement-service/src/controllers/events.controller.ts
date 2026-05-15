import { Request, Response, NextFunction } from 'express';
import { settlementService, SettlementService } from '../services/settlement.service';
import { BookingCompletedEvent } from '../types/events.types';
import { Settlement } from '../types/settlement.types';
import { ApiResponse, ErrorCode, SettlementDto } from '../types/api.types';
import { validateBookingCompletedEvent } from '../validators/events.validator';
import { ValidationError, GatewayError } from '../utils/errors';

export class EventsController {
  constructor(private service: SettlementService = settlementService) {}

  processBookingCompleted = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const traceId = req.traceId;
    const forceFailure = req.headers['x-force-failure'] === 'true';

    try {
      const validation = validateBookingCompletedEvent(req.body);
      if (!validation.valid) {
        throw new ValidationError('Invalid request payload', validation.errors);
      }

      const event = req.body as BookingCompletedEvent;
      const { settlement, isNew } = await this.service.processBookingCompleted(event, traceId, forceFailure);

      const statusCode = isNew ? 201 : 200;
      res.status(statusCode).json(this.successResponse(settlement, traceId));
    } catch (error) {
      if (error instanceof GatewayError) {
        const response: ApiResponse<null> = {
          success: false,
          error: {
            code: ErrorCode.GATEWAY_ERROR,
            message: error.message,
            details: error.details,
          },
          meta: {
            traceId,
            timestamp: new Date().toISOString(),
          },
        };
        res.status(502).json(response);
        return;
      }

      next(error);
    }
  };

  private successResponse(settlement: Settlement, traceId: string): ApiResponse<SettlementDto> {
    return {
      success: true,
      data: this.toDto(settlement),
      meta: {
        traceId,
        timestamp: new Date().toISOString(),
      },
    };
  }

  private toDto(settlement: Settlement): SettlementDto {
    return {
      settlementId: settlement.id,
      bookingId: settlement.bookingId,
      userId: settlement.userId,
      status: settlement.status,
      charges: {
        baseFareCents: settlement.baseFareCents,
        overageChargeCents: settlement.overageChargeCents,
        lateFeeCents: settlement.lateFeeCents,
        totalAmountCents: settlement.totalAmountCents,
      },
      payment: {
        preAuthId: settlement.preAuthId,
        preAuthAmountCents: settlement.preAuthAmountCents,
        capturedAmountCents: settlement.capturedAmountCents,
      },
      createdAt: settlement.createdAt.toISOString(),
      updatedAt: settlement.updatedAt.toISOString(),
    };
  }
}

export const eventsController = new EventsController();
