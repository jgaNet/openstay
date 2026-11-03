import { DomainEvent } from '@Architecture/Domain';
import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

/** What a booking's fact carries: the booking, its listing and the two people it concerns. */
export interface BookingFactPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
}

/**
 * A traveller's booking of a quote was confirmed at once, in an instant listing: its nights are taken, at the quote's price and
 * policy (ADR 7). Its host hears of it as a new booking, as of a request (ADR 8).
 */
export interface BookingConfirmedPayload extends BookingFactPayload {
  quoteId: string;
  /** What the traveller owes for the stay, in cents: the total of the quote (ADR 32). */
  total: number;
  /** The first night of the stay, as YYYY-MM-DD (ADR 37). */
  checkIn: string;
  /** The city's tourist tax the total includes, in cents (feature 38). */
  touristTax: number;
}

export class BookingConfirmedEvent extends DomainEvent<BookingConfirmedPayload> {}

/**
 * A traveller booked a stay: its nights are taken, and the booking is confirmed at once (an instant listing) or waits for
 * its host until `expiresAt` (a request, ADR 8). Recorded for every booking, so that its host hears of each new one.
 */
export interface BookingRequestedPayload extends BookingFactPayload {
  quoteId: string;
  expiresAt: string | null;
}

export class BookingRequestedEvent extends DomainEvent<BookingRequestedPayload> {}

/**
 * The host accepted a request: the booking is confirmed, and its nights are its own (ADR 8). It carries the total the traveller
 * owes from now, as a confirmed booking does (ADR 32).
 */
export class BookingRequestAcceptedEvent extends DomainEvent<
  BookingFactPayload & { total: number; checkIn: string; touristTax: number }
> {}

/**
 * The provider confirmed the payment of a confirmed booking: the booking is paid. Its status does not change, and nothing is
 * told to the host (ADR 32).
 */
export class BookingMarkedPaidEvent extends DomainEvent<BookingFactPayload> {}

/**
 * A confirmed booking nobody paid by its deadline lapsed, with nobody acting: its nights are free again, and its history says so
 * (ADR 34). Payments hears of it, and refunds what a late payment brings in (ADR 34).
 */
export class BookingLapsedEvent extends DomainEvent<BookingFactPayload> {}

/** The host declined a request: the booking is declined, and its nights are free again (ADR 8). */
export class BookingDeclinedEvent extends DomainEvent<BookingFactPayload> {}

/** A request nobody decided within its time was expired: its nights are free again, and its history says so (ADR 8). */
export class BookingRequestExpiredEvent extends DomainEvent<BookingFactPayload> {}

/**
 * A confirmed booking was cancelled, by its traveller or its host, at `at`; `refundable` is what the cancellation says is owed
 * back, in cents. Nothing is paid here: the refund is owed, not refunded (ADR 9).
 */
export interface BookingCancelledPayload extends BookingFactPayload {
  by: CancelledBy;
  at: string;
  refundable: number;
}

export class BookingCancelledEvent extends DomainEvent<BookingCancelledPayload> {}

/**
 * The traveller of a confirmed booking moved its dates: the stay, its lines and its total are the new ones (ADR 23). Nobody is
 * told: the host is not notified again, the booking being the same booking (request 19).
 */
export interface BookingDatesChangedPayload extends BookingFactPayload {
  checkIn: string;
  checkOut: string;
  total: number;
}

export class BookingDatesChangedEvent extends DomainEvent<BookingDatesChangedPayload> {}
