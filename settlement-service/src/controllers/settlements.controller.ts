import { Request, Response, NextFunction } from 'express';
import { settlementService, SettlementService } from '../services/settlement.service';
import { Settlement } from '../types/settlement.types';
import { ApiResponse, ErrorCode, SettlementDto } from '../types/api.types';
import { NotFoundError } from '../utils/errors';

export class SettlementsController {
  constructor(private service: SettlementService = settlementService) {}

  getSettlement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const traceId = req.traceId;
    const { bookingId } = req.params;

    try {
      const settlement = await this.service.getSettlement(bookingId);

      if (!settlement) {
        throw new NotFoundError(`Settlement not found for bookingId: ${bookingId}`);
      }

      res.status(200).json(this.successResponse(settlement, traceId));
    } catch (error) {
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

export const settlementsController = new SettlementsController();
