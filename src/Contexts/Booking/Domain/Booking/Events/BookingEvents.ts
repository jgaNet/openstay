import { DomainEvent } from '@Architecture/Domain';

import { CancelledBy } from '@Contexts/Booking/Domain/Booking/Refund';

/** The facts of one booking, as every booking event names them: its id, its listing, its host, its traveller and its stay. */
export interface BookingFacts {
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
}

/**
 * A traveller's booking was confirmed at once: its nights are taken, and it keeps the lines and policy of its quote. It owes `total`,
 * in cents, of which `touristTax` is the tourist tax the city asks for (the quote's external line).
 */
export class BookingConfirmedEvent extends DomainEvent<
  BookingFacts & { quoteId: string; total: number; touristTax: number }
> {}

/** A traveller asked to book a listing in request mode: the nights are held until the host decides, or until `expiresAt`. */
export class BookingRequestedEvent extends DomainEvent<BookingFacts & { quoteId: string; expiresAt: string }> {}

/**
 * A host accepted a request: the booking is confirmed, and owes `total`, in cents, of which `touristTax` is the tourist tax. It is a fact
 * of its own, not a confirmation made at once.
 */
export class BookingRequestAcceptedEvent extends DomainEvent<BookingFacts & { total: number; touristTax: number }> {}

/** A host declined a request: its nights are released. */
export class BookingDeclinedEvent extends DomainEvent<BookingFacts> {}

/** A request passed its time without a decision: its nights are released, and the expiry is recorded. */
export class BookingRequestExpiredEvent extends DomainEvent<BookingFacts> {}

/**
 * A confirmed booking's dates were changed by its traveller: its stay and lines are the new ones, and its nights are the
 * ones the calendar took. The host is not told again: this is no integration event.
 */
export class BookingDatesChangedEvent extends DomainEvent<
  BookingFacts & { previousCheckIn: string; previousCheckOut: string }
> {}

/**
 * A confirmed booking was cancelled, once, by its traveller or its host: its nights are released, and what is owed back is recorded,
 * of which `refundableTax` is the tourist tax (refunded in full whoever cancels, docs/adr/0040-tourist-tax-collected.md).
 */
export class BookingCancelledEvent extends DomainEvent<
  BookingFacts & { by: CancelledBy; refundable: number; refundableTax: number }
> {}

/** Payments says the booking's payment succeeded: the booking is paid, a fact of its own that its lapse and its dates respect. */
export class BookingMarkedPaidEvent extends DomainEvent<BookingFacts & { paidAt: string }> {}

/** A confirmed booking nobody paid by its deadline lapsed, with nobody acting: its nights are released. */
export class BookingLapsedEvent extends DomainEvent<BookingFacts & { dueBy: string }> {}
