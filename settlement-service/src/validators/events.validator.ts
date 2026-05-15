export interface ValidationResult {
  valid: boolean;
  errors?: Record<string, string>;
}

export function validateBookingCompletedEvent(body: unknown): ValidationResult {
  const errors: Record<string, string> = {};

  if (!body || typeof body !== 'object') {
    return { valid: false, errors: { body: 'Request body must be an object' } };
  }

  const event = body as Record<string, unknown>;

  const stringFields = ['event', 'bookingId', 'userId', 'scheduledEnd', 'actualEnd', 'preAuthId'];
  for (const field of stringFields) {
    if (typeof event[field] !== 'string' || event[field] === '') {
      errors[field] = `${field} is required and must be a non-empty string`;
    }
  }

  if (event.event !== 'BookingCompleted') {
    errors.event = 'event must be "BookingCompleted"';
  }

  const intFields = ['includedUnits', 'actualUnits', 'baseFareCents', 'preAuthAmountCents'];
  for (const field of intFields) {
    if (!Number.isInteger(event[field]) || (event[field] as number) < 0) {
      errors[field] = `${field} is required and must be a non-negative integer`;
    }
  }

  const dateFields = ['scheduledEnd', 'actualEnd'];
  for (const field of dateFields) {
    if (typeof event[field] === 'string') {
      const date = new Date(event[field] as string);
      if (isNaN(date.getTime())) {
        errors[field] = `${field} must be a valid ISO8601 date`;
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
  };
}
