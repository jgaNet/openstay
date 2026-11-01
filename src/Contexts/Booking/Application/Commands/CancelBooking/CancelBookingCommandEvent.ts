import { CommandEvent } from '@Architecture/Domain';

export interface CancelBookingPayload {
  bookingId: string;
}

/**
 * The traveller who made a confirmed booking, or its listing's host, cancels it, once: the cancellation says what is refundable,
 * the refund is owed, and the booking's nights are free again (ADR 9).
 */
export class CancelBookingCommandEvent extends CommandEvent<CancelBookingPayload> {}
