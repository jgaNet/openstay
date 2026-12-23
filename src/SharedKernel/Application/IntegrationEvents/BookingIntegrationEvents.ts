import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What a booking's stay is, as Booking says it to the other contexts: the parties, the dates and what it costs, in cents.
 */
export interface BookedStayPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  /** The city the listing is in, or null for a booking made before cities were kept: its tourist tax is the city's (ADR 42). */
  city: string | null;
  /** The tourist tax the stay carries for the city, in cents: collected for the city, not for the host (ADR 42). */
  touristTax: number;
  /** The card fee line the booking passes on to the traveller, in cents, inside `total`; 0 or absent without one (feature 90). */
  cardFee?: number;
  total: number;
  /** The currency every amount of the booking is in, ISO 4217; a fact told before currencies has none, and is in euros (ADR 86). */
  currency?: string;
}

/**
 * A stay was booked and is confirmed at once. Published by Booking in its own words, for the contexts that tell people of it,
 * and for Payments, which opens the payment the stay owes: `total` is what it costs, in cents (ADR 32). `dueBy` is the moment
 * the payment is due by, an ISO instant, which Booking decided at confirmation (ADR 34).
 */
export interface BookingConfirmedPayload extends BookedStayPayload {
  dueBy: string;
  /**
   * The listing's time zone (tz database), in which its host reads `dueBy`: added as an optional field (ADR 165); null when the
   * listing could not be read, absent from a fact published before it and from an accepted request.
   */
  timeZone?: string | null;
}

/** A stay was requested at a listing in request mode: it waits for its host until `expiresAt`. */
export interface BookingRequestedPayload extends BookedStayPayload {
  expiresAt: string;
}

/**
 * A request waiting for its host was accepted: the booking is confirmed, and owes its total by `dueBy` (ADR 32, ADR 34). `deposit`, at
 * an event venue that asks one, is the amount Payments holds on the traveller's card the day before the event and releases after, in
 * the minor unit of `currency`; absent for none (the event-venues storm).
 */
export interface BookingAcceptedPayload extends BookingConfirmedPayload {
  deposit?: number;
}

/** A confirmed booking moved to other dates: what it owes is now `total`, the new stay's (ADR 32). */
export interface BookingDatesChangedPayload {
  bookingId: string;
  /** The new stay's first night, YYYY-MM-DD: a payment still due follows it, as it follows the total (ADR 42). */
  checkIn: string;
  /**
   * The new stay's day of departure, YYYY-MM-DD: added as an optional field (the hotel-distribution storm), so that a channel manager is
   * told the stay as it now is; absent from a fact published before it.
   */
  checkOut?: string;
  /** The new stay's tourist tax for the city, in cents (ADR 42). */
  touristTax: number;
  /** The new stay's card fee line, in cents, inside `total`; 0 or absent without one (feature 90). */
  cardFee?: number;
  total: number;
}

/**
 * A confirmed booking was not paid by its deadline and lapsed, with nobody acting: its nights are free again (ADR 34). Payments
 * refunds it in full if its payment succeeds later.
 */
export interface BookingLapsedPayload {
  bookingId: string;
  /**
   * The traveller who did not pay and the host whose nights are freed, added as optional fields (the payment-deadline storm):
   * Notifications tells the host; a fact published before them has neither, and nobody is told of it.
   */
  travellerId?: string;
  hostId?: string;
}

/**
 * A confirmed booking not paid yet is close to its deadline, `dueBy` (an ISO instant): its traveller is reminded once
 * (the payment-deadline storm). Published by Booking's sweep, for Notifications.
 */
export interface PaymentReminderDuePayload {
  bookingId: string;
  travellerId: string;
  hostId: string;
  dueBy: string;
}

/**
 * A confirmed booking was cancelled: what the cancellation owes back is `refundable`, in cents, never more than was paid. Payments owes
 * that back to the traveller, once the booking's payment is made or at once if it is made (ADR 35). `travellerId` is the traveller
 * the booking is theirs, the account a notice of it is for. `by` is who cancelled: the traveller, the host of the listing, or the
 * platform, when the host's account was suspended and its stays to come are cancelled (request 66). Notifications tells the party
 * that did not cancel (the cancellation-notices storm). `cancelledAt` is when it was cancelled, as an ISO 8601 instant: Moderation
 * counts a traveller's cancellations in the 24 hours up to it (feature 68, ADR 71).
 */
export interface BookingCancelledPayload {
  bookingId: string;
  travellerId: string;
  by: 'traveller' | 'host' | 'platform';
  refundable: number;
  cancelledAt: string;
  /**
   * The host of the listing and the stay's first night and day of departure (YYYY-MM-DD), added as optional fields (the
   * cancellation-notices storm), so that the host is told of a cancellation they did not make; a fact published before them has
   * none, and its host is not told.
   */
  hostId?: string;
  checkIn?: string;
  checkOut?: string;
}

export class BookingConfirmedIntegrationEvent extends IntegrationEvent<BookingConfirmedPayload> {}

export class BookingCancelledIntegrationEvent extends IntegrationEvent<BookingCancelledPayload> {}

export class BookingRequestedIntegrationEvent extends IntegrationEvent<BookingRequestedPayload> {}

export class BookingAcceptedIntegrationEvent extends IntegrationEvent<BookingAcceptedPayload> {}

/**
 * A request did not become a stay: its host declined it, or it expired undecided. Its nights are free again and nothing was owed
 * for it. `travellerId` is the account a notice of it is for (ADR 120).
 */
export interface BookingRequestEndedPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
}

export class BookingDeclinedIntegrationEvent extends IntegrationEvent<BookingRequestEndedPayload> {}

/**
 * A traveller took back a request still waiting for its host (the withdraw-a-request storm): its nights are free again and nothing was
 * owed for it, so nothing is refunded. It is not a cancellation. `hostId` is the account a notice of it is for; `checkIn` and
 * `checkOut` are the stay's first night and day of departure (YYYY-MM-DD); `withdrawnAt` is when it was withdrawn, an ISO instant.
 */
export interface BookingRequestWithdrawnPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  withdrawnAt: string;
}

export class BookingRequestWithdrawnIntegrationEvent extends IntegrationEvent<BookingRequestWithdrawnPayload> {}

export class BookingRequestExpiredIntegrationEvent extends IntegrationEvent<BookingRequestEndedPayload> {}

export class BookingDatesChangedIntegrationEvent extends IntegrationEvent<BookingDatesChangedPayload> {}

export class BookingLapsedIntegrationEvent extends IntegrationEvent<BookingLapsedPayload> {}

export class PaymentReminderDueIntegrationEvent extends IntegrationEvent<PaymentReminderDuePayload> {}

/**
 * An imported calendar event shares a night with a confirmed booking of the listing, so the booking stands and the host is told
 * (feature 97). `id` is the conflict's identity, born once in Booking and kept for the same calendar, event and booking for ever:
 * a notice of it is sent once, however often the event moves, leaves the booking's nights and comes back, or a sweep runs again.
 * `url` is the calendar's address, `uid` the event's UID; `from` is its first night and `to` the day after its last, both
 * YYYY-MM-DD. `hostId` and `listingId` are the listing's, `bookingId` the booking the nights are shared with.
 */
export interface CalendarConflictFoundPayload {
  id: string;
  bookingId: string;
  listingId: string;
  hostId: string;
  url: string;
  uid: string;
  from: string;
  to: string;
}

export class CalendarConflictFoundIntegrationEvent extends IntegrationEvent<CalendarConflictFoundPayload> {}

/**
 * A booking's stay was paid, as Booking heard it from Payments: `method` is `card` when the traveller paid through the provider and
 * `direct` when the host declared it paid (ADR 40). Notifications tells the host of a card payment that it is received, and that the
 * payout follows the arrival (feature arrival-held-payout). Amounts in the minor unit of `currency`.
 */
export interface StayPaidPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
  method: 'card' | 'direct';
  /** When it was paid, an ISO instant (ADR 121). */
  paidAt?: string;
  /**
   * The latest moment its payout is released when the traveller reports nothing at the arrival: the arrival time plus 24 hours, an
   * ISO instant; null when the listing's arrival could not be read (ADR 121).
   */
  payoutReleasedBy?: string | null;
  /** The listing's time zone, in which the two instants are told (tz database); null with `payoutReleasedBy`. */
  timeZone?: string | null;
}

/**
 * A paid stay's arrival instructions fell due, the day before its check-in: Notifications sends them to the traveller by email, or,
 * when the host side wrote none (`instructions` null), invites them to write to the host. `arrivesAt` is when the traveller may arrive,
 * an ISO instant, read in the listing's time zone `timeZone`.
 */
export interface ArrivalInstructionsDuePayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  arrivesAt: string;
  /** The listing's time zone, from the tz database, in which `arrivesAt` is told. */
  timeZone: string;
  instructions: string | null;
}

/**
 * A stay's arrival is settled: confirmed by its traveller, or presumed (`presumed` true) when nobody confirmed nor claimed it 24 hours
 * after the arrival time. Payments releases a card payment's payout from then on, unless a claim holds it (ADR 118).
 */
export interface ArrivalConfirmedPayload {
  bookingId: string;
  presumed: boolean;
  at: string;
}

export class StayPaidIntegrationEvent extends IntegrationEvent<StayPaidPayload> {}

export class ArrivalInstructionsDueIntegrationEvent extends IntegrationEvent<ArrivalInstructionsDuePayload> {}

export class ArrivalConfirmedIntegrationEvent extends IntegrationEvent<ArrivalConfirmedPayload> {}
