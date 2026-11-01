import { CommandEvent } from '@Architecture/Domain';

export interface DeclineBookingRequestPayload {
  bookingId: string;
}

/** The host of a listing declines a request of it: the booking is declined, and its nights are free again (ADR 8). */
export class DeclineBookingRequestCommandEvent extends CommandEvent<DeclineBookingRequestPayload> {}
