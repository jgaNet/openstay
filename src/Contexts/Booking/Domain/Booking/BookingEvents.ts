import { DomainEvent } from '@Architecture/Domain';

/** A stay was booked and is confirmed at once: the listing takes instant bookings. The fact the booking records when it is made. */
export class BookingConfirmedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
}> {}

/**
 * A traveller asked for a stay at a listing in request mode: it waits for its host, and `expiresAt` is the moment it
 * expires if nobody decides. The fact the booking records when it is made, instead of a confirmation.
 */
export class BookingRequestedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  expiresAt: string;
}> {}

/** The host accepted a request waiting for them: the booking is confirmed and its nights are kept for good. */
export class BookingRequestAcceptedEvent extends DomainEvent<{ bookingId: string; listingId: string }> {}

/** The host declined a request waiting for them: the booking is declined and its nights are free again. */
export class BookingDeclinedEvent extends DomainEvent<{ bookingId: string; listingId: string }> {}

/**
 * A request was not decided within its time and is expired. Recorded by the sweep that finds it, by nobody: the request
 * already reads as expired once its time has passed, and its nights are free again from that moment.
 */
export class BookingRequestExpiredEvent extends DomainEvent<{ bookingId: string; listingId: string }> {}
