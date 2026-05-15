import { validateBookingCompletedEvent } from '../../src/validators/events.validator';

describe('EventsValidator', () => {
  describe('validateBookingCompletedEvent', () => {
    const validEvent = {
      event: 'BookingCompleted',
      bookingId: 'bk_8f2a',
      userId: 'user_123',
      scheduledEnd: '2026-04-10T18:00:00Z',
      actualEnd: '2026-04-10T19:30:00Z',
      includedUnits: 200,
      actualUnits: 237,
      baseFareCents: 8500,
      preAuthId: 'auth_xyz',
      preAuthAmountCents: 50000,
    };

    it('should validate a correct event', () => {
      const result = validateBookingCompletedEvent(validEvent);

      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
    });

    it('should reject non-object body', () => {
      const result = validateBookingCompletedEvent(null);

      expect(result.valid).toBe(false);
      expect(result.errors?.body).toBeDefined();
    });

    it('should reject wrong event type', () => {
      const result = validateBookingCompletedEvent({
        ...validEvent,
        event: 'WrongEvent',
      });

      expect(result.valid).toBe(false);
      expect(result.errors?.event).toBeDefined();
    });

    it('should reject missing required string fields', () => {
      const result = validateBookingCompletedEvent({
        ...validEvent,
        bookingId: '',
      });

      expect(result.valid).toBe(false);
      expect(result.errors?.bookingId).toBeDefined();
    });

    it('should reject negative integer fields', () => {
      const result = validateBookingCompletedEvent({
        ...validEvent,
        baseFareCents: -100,
      });

      expect(result.valid).toBe(false);
      expect(result.errors?.baseFareCents).toBeDefined();
    });

    it('should reject invalid date formats', () => {
      const result = validateBookingCompletedEvent({
        ...validEvent,
        scheduledEnd: 'not-a-date',
      });

      expect(result.valid).toBe(false);
      expect(result.errors?.scheduledEnd).toBeDefined();
    });

    it('should reject float values for integer fields', () => {
      const result = validateBookingCompletedEvent({
        ...validEvent,
        actualUnits: 237.5,
      });

      expect(result.valid).toBe(false);
      expect(result.errors?.actualUnits).toBeDefined();
    });
  });
});
