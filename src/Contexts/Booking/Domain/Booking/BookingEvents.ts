import { DomainEvent } from '@Architecture/Domain';

import { CancelledBy } from './Refund';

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

/**
 * A traveller moved a confirmed booking to other dates: it keeps its policy and house rules, and its lines are the new
 * stay's. The nights are released and taken by the calendar in the same transaction. No integration event carries it:
 * the host is not told again, as the booking is the same booking (ADR 22).
 */
export class BookingDatesChangedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
}> {}

/**
 * A confirmed booking was cancelled, by the traveller who made it or the host of its listing. `refundable` is what the
 * cancellation owes back, in cents: owed, not refunded, as nothing has been paid through OpenStay yet.
 */
export class BookingCancelledEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  by: CancelledBy;
  refundable: number;
}> {}
