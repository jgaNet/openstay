import { DomainEvent } from '@Architecture/Domain';

import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** A traveller booked a stay from their quote and it is confirmed, at the quote's lines and policy. */
export class BookingConfirmedEvent extends DomainEvent<{
  bookingId: string;
  quoteId: string;
  travellerId: string;
  hostId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
}> {}

/** A traveller asked to book a stay at a listing booked on request; its host decides before `expiresAt`. */
export class BookingRequestedEvent extends DomainEvent<{
  bookingId: string;
  quoteId: string;
  travellerId: string;
  hostId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  expiresAt: string;
}> {}

/** The host accepted a request: the booking is confirmed. A fact of its own, not a booking confirmed at once. */
export class BookingRequestAcceptedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  acceptedAt: string;
}> {}

/** The host declined a request; its nights are free again. */
export class BookingDeclinedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  declinedAt: string;
}> {}

/** Nobody decided a request in time: it expired at `expiredAt`, and its nights are free again. */
export class BookingRequestExpiredEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  expiredAt: string;
}> {}

/**
 * Its traveller or its host cancelled a confirmed booking: `refundable` cents of its `total` are owed back
 * under the policy it was made with (storm cancel-a-booking); its nights are free again.
 */
export class BookingCancelledEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  cancelledBy: 'traveller' | 'host';
  cancelledAt: string;
  cancellationPolicy: string;
  total: number;
  refundable: number;
}> {}
