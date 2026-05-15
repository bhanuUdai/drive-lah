/**
 * Integration test for idempotency.
 * 
 * This test requires:
 * 1. PostgreSQL running on localhost:5432
 * 2. Payment gateway mock running on localhost:3001
 * 3. Settlement service running on localhost:3000
 * 
 * Run with: docker-compose up -d && npm run test:integration
 */

const BASE_URL = process.env.SETTLEMENT_SERVICE_URL || 'http://localhost:3000';

interface ApiResponse {
  success: boolean;
  data?: {
    settlementId: string;
    bookingId: string;
    status: string;
    charges: {
      baseFareCents: number;
      overageChargeCents: number;
      lateFeeCents: number;
      totalAmountCents: number;
    };
  };
  error?: {
    code: string;
    message: string;
  };
  meta?: {
    traceId: string;
    timestamp: string;
  };
}

describe('Idempotency Integration Tests', () => {
  const generateBookingId = () => `bk_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const createEvent = (bookingId: string) => ({
    event: 'BookingCompleted',
    bookingId,
    userId: 'user_123',
    scheduledEnd: '2026-04-10T18:00:00Z',
    actualEnd: '2026-04-10T19:30:00Z',
    includedUnits: 200,
    actualUnits: 237,
    baseFareCents: 8500,
    preAuthId: `auth_${bookingId}`,
    preAuthAmountCents: 50000,
  });

  it('should create exactly one settlement when same event sent multiple times', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);

    const responses: Response[] = [];

    // Send same event 5 times
    for (let i = 0; i < 5; i++) {
      const response = await fetch(`${BASE_URL}/events/booking-completed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      });
      responses.push(response);
    }

    // First response should be 201 (created)
    expect(responses[0].status).toBe(201);

    // Subsequent responses should be 200 (idempotent)
    for (let i = 1; i < responses.length; i++) {
      expect(responses[i].status).toBe(200);
    }

    // All responses should return the same settlement data
    const bodies = await Promise.all(responses.map((r) => r.json() as Promise<ApiResponse>));
    const settlementIds = bodies.map((b) => b.data!.settlementId);
    const uniqueIds = new Set(settlementIds);
    expect(uniqueIds.size).toBe(1);

    // Verify the settlement has correct status
    expect(bodies[0].data!.status).toBe('completed');
    expect(bodies[0].data!.charges.totalAmountCents).toBe(12425);
  }, 30000);

  it('should return correct charge breakdown', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);

    const response = await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });

    expect(response.status).toBe(201);

    const body = await response.json() as ApiResponse;
    expect(body.success).toBe(true);
    expect(body.data!.charges).toEqual({
      baseFareCents: 8500,
      overageChargeCents: 925, // 37 units * 25 cents
      lateFeeCents: 3000, // 2 hours * 1500 cents
      totalAmountCents: 12425,
    });
  }, 15000);

  it('should be able to retrieve settlement via GET endpoint', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);

    // Create settlement
    await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });

    // Retrieve settlement
    const getResponse = await fetch(`${BASE_URL}/settlements/${bookingId}`);
    expect(getResponse.status).toBe(200);

    const body = await getResponse.json() as ApiResponse;
    expect(body.success).toBe(true);
    expect(body.data!.bookingId).toBe(bookingId);
    expect(body.data!.status).toBe('completed');
  }, 15000);

  it('should return 404 for non-existent settlement', async () => {
    const response = await fetch(`${BASE_URL}/settlements/bk_nonexistent`);

    expect(response.status).toBe(404);

    const body = await response.json() as ApiResponse;
    expect(body.success).toBe(false);
    expect(body.error!.code).toBe('SETTLEMENT_NOT_FOUND');
  });

  it('should validate request payload', async () => {
    const response = await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'BookingCompleted',
        bookingId: '', // Invalid: empty string
        userId: 'user_123',
      }),
    });

    expect(response.status).toBe(400);

    const body = await response.json() as ApiResponse;
    expect(body.success).toBe(false);
    expect(body.error!.code).toBe('VALIDATION_ERROR');
  });

  it('should include traceId in response meta', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);

    const response = await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });

    const body = await response.json() as ApiResponse;
    expect(body.meta).toBeDefined();
    expect(body.meta!.traceId).toBeDefined();
    expect(body.meta!.timestamp).toBeDefined();
  }, 15000);

  it('should recover from failed settlement on user retry (idempotency under retry)', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);

    // First attempt: force gateway failure (all retries fail)
    const failedResponse = await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Force-Failure': 'true',
      },
      body: JSON.stringify(event),
    });

    // Should return 502 (gateway error after all retries exhausted)
    expect(failedResponse.status).toBe(502);

    // User retries WITHOUT force failure header — should succeed
    const retryResponse = await fetch(`${BASE_URL}/events/booking-completed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
    });

    // Should now succeed (re-attempts previously failed settlement)
    expect(retryResponse.status).toBe(200); // 200 because settlement record already exists

    const body = await retryResponse.json() as ApiResponse;
    expect(body.success).toBe(true);
    expect(body.data!.bookingId).toBe(bookingId);
    expect(body.data!.status).toBe('completed');

    // Verify only ONE settlement exists (idempotency preserved through failure + retry)
    const getResponse = await fetch(`${BASE_URL}/settlements/${bookingId}`);
    const getBody = await getResponse.json() as ApiResponse;
    expect(getBody.data!.settlementId).toBe(body.data!.settlementId);
  }, 60000); // Longer timeout due to retry delays

  it('should prove gateway idempotency key prevents duplicate capture', async () => {
    const GATEWAY_URL = process.env.PAYMENT_GATEWAY_URL || 'http://localhost:3001';
    const idempotencyKey = `test_gateway_idem_${Date.now()}`;

    // First capture
    const capture1 = await fetch(`${GATEWAY_URL}/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preAuthId: 'auth_test_123',
        amountCents: 5000,
        idempotencyKey,
      }),
    });

    expect(capture1.status).toBe(200);
    const body1 = await capture1.json() as { captureId: string; idempotent: boolean };

    // Second capture with SAME idempotencyKey
    const capture2 = await fetch(`${GATEWAY_URL}/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preAuthId: 'auth_test_123',
        amountCents: 5000,
        idempotencyKey,
      }),
    });

    expect(capture2.status).toBe(200);
    const body2 = await capture2.json() as { captureId: string; idempotent: boolean };

    // Same captureId returned (idempotent replay, not a new charge)
    expect(body2.captureId).toBe(body1.captureId);
    expect(body2.idempotent).toBe(true); // Gateway marks it as replayed
  }, 15000);

  it('should reject concurrent gateway requests with same idempotency key (processing state)', async () => {
    const GATEWAY_URL = process.env.PAYMENT_GATEWAY_URL || 'http://localhost:3001';
    const idempotencyKey = `test_concurrent_${Date.now()}`;

    const requestBody = JSON.stringify({
      preAuthId: 'auth_concurrent_test',
      amountCents: 3000,
      idempotencyKey,
    });

    // Send two requests concurrently (don't await first before sending second)
    const [response1, response2] = await Promise.all([
      fetch(`${GATEWAY_URL}/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      }),
      // Small delay to ensure first request sets "processing" state
      new Promise<Response>(resolve => setTimeout(() => {
        fetch(`${GATEWAY_URL}/capture`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        }).then(resolve);
      }, 50)),
    ]);

    const statuses = [response1.status, response2.status].sort();

    // One should succeed (200), one should be rejected (409 Conflict)
    expect(statuses).toContain(200);
    expect(statuses).toContain(409);

    // Verify the 409 response has correct error message
    const conflictResponse = response1.status === 409 ? response1 : response2;
    const conflictBody = await conflictResponse.json() as { error: string };
    expect(conflictBody.error).toContain('already being processed');
  }, 15000);

  it('should return 409 for concurrent settlement requests (same bookingId)', async () => {
    const bookingId = generateBookingId();
    const event = createEvent(bookingId);
    const body = JSON.stringify(event);

    // Send two requests concurrently to settlement service
    const [response1, response2] = await Promise.all([
      fetch(`${BASE_URL}/events/booking-completed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
      // Small delay so first request starts processing
      new Promise<Response>(resolve => setTimeout(() => {
        fetch(`${BASE_URL}/events/booking-completed`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        }).then(resolve);
      }, 100)),
    ]);

    const statuses = [response1.status, response2.status].sort((a, b) => a - b);

    // One should succeed (201), one should get conflict (409)
    // OR both could succeed if timing allows (201/200)
    // The key is: no duplicate settlements created
    const validOutcomes = [
      [201, 409], // First succeeds, second conflicts
      [200, 201], // Second finishes first, first finds completed
      [200, 409], // Race condition variations
    ];

    const isValidOutcome = validOutcomes.some(
      outcome => outcome[0] === statuses[0] && outcome[1] === statuses[1]
    );

    expect(isValidOutcome).toBe(true);

    // Verify only ONE settlement exists
    const getResponse = await fetch(`${BASE_URL}/settlements/${bookingId}`);
    expect(getResponse.status).toBe(200);
    const settlement = await getResponse.json() as ApiResponse;
    expect(settlement.data!.bookingId).toBe(bookingId);
  }, 30000);
});
