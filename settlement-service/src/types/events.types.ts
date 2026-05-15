export interface BookingCompletedEvent {
  event: 'BookingCompleted';
  bookingId: string;
  userId: string;
  scheduledEnd: string;
  actualEnd: string;
  includedUnits: number;
  actualUnits: number;
  baseFareCents: number;
  preAuthId: string;
  preAuthAmountCents: number;
}
