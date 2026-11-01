import { CommandEvent } from '@Architecture/Domain';

export interface AcceptBookingRequestPayload {
  bookingId: string;
}

/** The host of a listing accepts a request of it: the booking is confirmed, and its nights are held for good (ADR 8). */
export class AcceptBookingRequestCommandEvent extends CommandEvent<AcceptBookingRequestPayload> {}
