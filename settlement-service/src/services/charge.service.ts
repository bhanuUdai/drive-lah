import { ChargeBreakdown } from '../types/settlement.types';

const OVERAGE_RATE_CENTS = 25;
const LATE_FEE_RATE_CENTS = 1500;

export interface ChargeCalculationInput {
  baseFareCents: number;
  includedUnits: number;
  actualUnits: number;
  scheduledEnd: Date;
  actualEnd: Date;
}

export function calculateCharge(input: ChargeCalculationInput): ChargeBreakdown {
  const { baseFareCents, includedUnits, actualUnits, scheduledEnd, actualEnd } = input;

  const extraUnits = Math.max(0, actualUnits - includedUnits);
  const overageChargeCents = extraUnits * OVERAGE_RATE_CENTS;

  const lateMs = actualEnd.getTime() - scheduledEnd.getTime();
  const lateHours = Math.max(0, Math.ceil(lateMs / (1000 * 60 * 60)));
  const lateFeeCents = lateHours * LATE_FEE_RATE_CENTS;

  const totalAmountCents = baseFareCents + overageChargeCents + lateFeeCents;

  return {
    baseFareCents,
    overageChargeCents,
    lateFeeCents,
    totalAmountCents,
  };
}
