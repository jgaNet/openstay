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
  /** The city the listing is in, or null for a booking made before cities were kept (ADR 42). */
  city: string | null;
  /** The tourist tax the stay carries for the city, in cents (ADR 42). */
  touristTax: number;
  /** The card fee line the booking passes on to the traveller, in cents; 0 without one (feature 90). */
  cardFee: number;
  /** The currency every amount of the booking is in, ISO 4217: its quote's (ADR 86). */
  currency: string;
  total: number;
  /** When the payment is due by, an ISO instant (ADR 34). */
  dueBy: string;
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
  city: string | null;
  touristTax: number;
  /** The card fee line the booking passes on to the traveller, in cents; 0 without one (feature 90). */
  cardFee: number;
  /** The currency every amount of the booking is in, ISO 4217: its quote's (ADR 86). */
  currency: string;
  total: number;
  expiresAt: string;
}> {}

/**
 * The host accepted a request waiting for them: the booking is confirmed and its nights are kept for good. It owes its total
 * from now on, as a confirmed stay does (ADR 32).
 */
export class BookingRequestAcceptedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  city: string | null;
  touristTax: number;
  /** The card fee line the booking passes on to the traveller, in cents; 0 without one (feature 90). */
  cardFee: number;
  /** The currency every amount of the booking is in, ISO 4217: its quote's (ADR 86). */
  currency: string;
  total: number;
  /** When the payment is due by, an ISO instant, from the moment of acceptance (ADR 34). */
  dueBy: string;
  /** The deposit held on the traveller's card for an event venue, in the booking's currency's minor unit; absent for none. */
  deposit?: number;
}> {}

/**
 * The payment of a booking was made, as Payments says: the booking is paid. Its status does not change (ADR 32). `method` is how:
 * `card` through the provider, or `direct` when the host declared it paid (ADR 40); with the stay's parties, dates and total, so
 * that its host can be told a card payment was received (feature arrival-held-payout).
 */
export class BookingMarkedPaidEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  method: PaidBy;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
  /** When it was paid, an ISO instant (ADR 121). */
  paidAt: string;
  /** The listing's arrival hour, HH:MM, kept with the booking's house rules: the arrival it reads from it settles the payout. */
  checkInFrom: string;
}> {}

/** How Payments said a booking was paid: by card through the provider, or directly to the host as the host declared it (ADR 40). */
export type PaidBy = 'card' | 'direct';

/**
 * The arrival instructions of a paid booking fell due, the day before its check-in: recorded once by the sweep, by nobody.
 * `instructions` are the listing's as they stood then, or null when its host side wrote none.
 */
export class ArrivalInstructionsDueEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  arrivesAt: string;
  /** The listing's time zone, in which `arrivesAt` is read (tz database). */
  timeZone: string;
  instructions: string | null;
}> {}

/** The traveller confirmed their arrival, from the check-in day on: the arrival is settled, and the host can be paid. */
export class ArrivalConfirmedEvent extends DomainEvent<{ bookingId: string; listingId: string; at: string }> {}

/**
 * Nobody confirmed nor claimed an arrival paid by card 24 hours after its arrival time: it is presumed, by the sweep, by nobody.
 * The arrival is settled, and the host can be paid.
 */
export class ArrivalPresumedEvent extends DomainEvent<{ bookingId: string; listingId: string; at: string }> {}

/**
 * A confirmed booking was not paid by its deadline: it lapsed, with nobody acting. Its nights are free again, and Payments
 * refunds it in full if its payment succeeds later (ADR 34). Recorded by the sweep that finds it, by nobody.
 */
export class BookingLapsedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  /** The traveller who did not pay, and the host whose nights are freed: the host is told (the payment-deadline storm). */
  travellerId: string;
  hostId: string;
}> {}

/**
 * A confirmed booking not paid yet is close to its deadline: its traveller is reminded, once, `PAYMENT_REMINDER_SECONDS` before it
 * (the payment-deadline storm). Recorded by the sweep, by nobody. `dueBy` is the deadline, an ISO instant.
 */
export class PaymentReminderDueEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  dueBy: string;
}> {}

/**
 * The traveller sent a proof of transfer, as Payments says: the booking does not lapse while the host side checks it, and keeps its
 * deadline (feature 73), or a payment is under way at the provider (ADR 76). `proofId` is what holds it, as Payments made it: the
 * proof's id, or the payment's; `at` when Booking heard it, an ISO instant.
 */
export class BookingLapseHeldEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  proofId: string;
  at: string;
}> {}

/**
 * The host side contested the proof that held the lapse, or the payment that held it failed, as Payments says: the booking lapses
 * again under its original deadline, at the next sweep once it has passed (feature 73, ADR 76).
 */
export class BookingLapseResumedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  proofId: string;
  at: string;
}> {}

/** The host declined a request waiting for them: the booking is declined and its nights are free again. */
export class BookingDeclinedEvent extends DomainEvent<{ bookingId: string; listingId: string; travellerId: string }> {}

/**
 * A request was not decided within its time and is expired. Recorded by the sweep that finds it, by nobody: the request
 * already reads as expired once its time has passed, and its nights are free again from that moment.
 */
export class BookingRequestExpiredEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
}> {}

/**
 * A traveller took back a request still waiting for its host, by cancelling it (the withdraw-a-request storm): it is withdrawn, its
 * nights are freed by the calendar in the same transaction, and nothing was owed, so nothing is refunded. It is not a cancellation: a
 * subscriber to cancellations hears nothing of it. `withdrawnAt` is when it was withdrawn, an ISO instant.
 */
export class BookingRequestWithdrawnEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  withdrawnAt: string;
}> {}

/**
 * A traveller moved a confirmed booking to other dates: it keeps its policy and house rules, and its lines are the new
 * stay's. The nights are released and taken by the calendar in the same transaction. The host is not told again, as the
 * booking is the same booking (ADR 22); Payments hears of the new `total`, which is what the booking owes (ADR 32).
 */
export class BookingDatesChangedEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  /** The tourist tax the new stay carries for the city, in cents (ADR 42). */
  touristTax: number;
  /** The card fee line the booking passes on to the traveller, in cents; 0 without one (feature 90). */
  cardFee: number;
  /** The currency every amount of the booking is in, ISO 4217: its quote's (ADR 86). */
  currency: string;
  total: number;
}> {}

/**
 * A confirmed booking was cancelled, by the traveller who made it or the host of its listing. `refundable` is what the
 * cancellation owes back, in cents: owed, not refunded, as nothing has been paid through Akoste yet.
 */
export class BookingCancelledEvent extends DomainEvent<{
  bookingId: string;
  listingId: string;
  /** The traveller the booking is theirs, and the host of its listing: the party that did not cancel is told. */
  travellerId: string;
  hostId: string;
  /** The stay's first night and day of departure, YYYY-MM-DD, as a notice of the cancellation says them. */
  checkIn: string;
  checkOut: string;
  by: CancelledBy;
  refundable: number;
  /** When it was cancelled, as an ISO 8601 instant. */
  cancelledAt: string;
}> {}
