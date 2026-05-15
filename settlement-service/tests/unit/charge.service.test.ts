import { calculateCharge, ChargeCalculationInput } from '../../src/services/charge.service';

describe('ChargeService', () => {
  describe('calculateCharge', () => {
    it('should return base fare only when no overage and on time', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 150,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T17:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.baseFareCents).toBe(8500);
      expect(result.overageChargeCents).toBe(0);
      expect(result.lateFeeCents).toBe(0);
      expect(result.totalAmountCents).toBe(8500);
    });

    it('should calculate overage charge for extra units', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 237,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T18:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.overageChargeCents).toBe(925); // 37 * 25
      expect(result.lateFeeCents).toBe(0);
      expect(result.totalAmountCents).toBe(9425);
    });

    it('should calculate late fee with ceiling rounding', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 200,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T19:30:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.overageChargeCents).toBe(0);
      expect(result.lateFeeCents).toBe(3000); // ceil(1.5) = 2 hours * 1500
      expect(result.totalAmountCents).toBe(11500);
    });

    it('should calculate both overage and late fee', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 237,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T19:30:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.baseFareCents).toBe(8500);
      expect(result.overageChargeCents).toBe(925);
      expect(result.lateFeeCents).toBe(3000);
      expect(result.totalAmountCents).toBe(12425);
    });

    it('should round up 1 minute late to 1 hour', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 200,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T18:01:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.lateFeeCents).toBe(1500); // 1 hour
    });

    it('should handle exactly on time (zero late fee)', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 200,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T18:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.lateFeeCents).toBe(0);
    });

    it('should handle exactly at included units (zero overage)', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 200,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T18:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.overageChargeCents).toBe(0);
    });

    it('should clamp overage to zero when under included units', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 100,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T18:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.overageChargeCents).toBe(0);
      expect(result.totalAmountCents).toBe(8500);
    });

    it('should clamp late fee to zero when returned early', () => {
      const input: ChargeCalculationInput = {
        baseFareCents: 8500,
        includedUnits: 200,
        actualUnits: 200,
        scheduledEnd: new Date('2026-04-10T18:00:00Z'),
        actualEnd: new Date('2026-04-10T16:00:00Z'),
      };

      const result = calculateCharge(input);

      expect(result.lateFeeCents).toBe(0);
      expect(result.totalAmountCents).toBe(8500);
    });
  });
});
