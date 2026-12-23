import { BookingSourceName } from './BookingSource';
import { HouseRules, QuoteLine, QuoteNight } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

/**
 * Where a booking is. `requested` is a request waiting for its host; `confirmed` is a stay that is kept; `declined` is a
 * request its host declined; `expired` is a request nobody decided in time; `cancelled` is a confirmed stay cancelled
 * by its traveller or its host; `lapsed` is a confirmed stay not paid by its deadline, whose nights are free again (ADR 34);
 * `withdrawn` is a request its traveller took back before its host answered (the withdraw-a-request storm). A request past its
 * time reads as `expired`.
 */
export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'expired' | 'cancelled' | 'lapsed' | 'withdrawn';

/**
 * What a booking's history records: a state it became, or `changed`, a confirmed booking the traveller moved to other
 * dates. A change keeps the booking where it is: its status stays `confirmed`.
 */
export type BookingHistoryStatus = BookingStatus | 'changed';

/**
 * What a cancellation owes back: `owed` until Akoste asks the provider for it, `pending` while the provider refunds it, `refunded`
 * once the provider says so (ADR 35). Never `refunded` before the provider says so.
 */
export type RefundStatus = 'owed' | 'pending' | 'refunded';

/** A cancelled booking: who cancelled it, when, and what the cancellation says is refundable, in cents. */
export interface CancellationView {
  by: 'traveller' | 'host' | 'platform';
  at: string;
  refundable: number;
}

/** A booking as a screen reads it: the stay, and the lines and policy it was booked with, kept as the quote showed them. */
export interface BookingView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The children among the guests, as the quote the booking was made from states them (feature 91). */
  children: number;
  lines: QuoteLine[];
  /** The price of each night of the stay before any discount, as the quote showed them: they add up to the nights line. */
  nightlyPrices: QuoteNight[];
  total: number;
  /** The currency every amount is in, ISO 4217 (ADR 86). */
  currency: string;
  cancellationPolicy: string;
  /** The house rules the quote showed, as they were accepted. */
  houseRules: HouseRules;
  /** The version of the terms the traveller accepted when booking, or null (request 98). */
  termsVersion?: string | null;
  /** What the traveller wrote to introduce themselves to the host, or null when they sent nothing (the free-hosting storm). */
  introduction?: string | null;
  /**
   * The event a venue was asked for: its type, the people received, those who sleep, and the deposit held on the traveller's card, in the
   * minor unit of `currency` (0 for none); null for a stay at a home (the event-venues storm).
   */
  event?: { type: string; attendees: number; sleepers: number; deposit: number } | null;
  status: BookingStatus;
  /** When the booking was made, an ISO instant: what a list of bookings is ordered by, the latest first. */
  madeAt: string;
  /**
   * When Payments said the booking was paid, an ISO instant, and how: by card through the provider, or directly to the host
   * (ADR 40); null until then. Read with the list, so a screen can tell a paid stay from one still to pay without reading each.
   */
  paidAt: string | null;
  paidBy: 'card' | 'direct' | null;
  /** Only a request waiting for its host has one: the moment it expires if nobody decides. */
  expiresAt?: string;
  /** Only a cancelled booking has one: who cancelled it, when, and what is refundable. */
  cancellation?: CancellationView;
  /** Only a cancelled booking has one: what is owed back, and that it is owed, not refunded. */
  refund?: { amount: number; status: RefundStatus };
  /** Only a booking confirmed, or cancelled once confirmed, has one: the other party's email, read from Accounts. */
  contact?: { email: string };
  /**
   * Only the traveller's list has one (GET /bookings/mine): where the stay stands on Akoste's date, the UTC day of the one clock —
   * `upcoming` before its check-in, `ongoing` from its check-in to the day before its check-out, `past` from its check-out on.
   * It says the dates against today, whatever the booking's status.
   */
  stay?: 'upcoming' | 'ongoing' | 'past';
  /** Read by one booking (GET): what the booking's payment is, or null for a booking Payments owes nothing for (ADR 32). */
  payment?: PaymentStatusView | null;
  /** Read by one booking (GET): what cancelling it now would refund the traveller, for the reader as the party cancelling (ADR 100). */
  cancellationNow?: { by: 'traveller' | 'host'; refundable: number };
  /** Read by one booking (GET): what binds an approval of its cancellation by this reader (ADR 100). */
  digest?: string;
}

/** Where a booking's arrival stands, as the arrival instructions are read with it: who may read them, and whether it is settled. */
export interface BookingArrivalView {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  status: BookingStatus;
  checkIn: string;
  /** The hour the house rules the traveller accepted let them arrive from, HH:MM. */
  checkInFrom: string;
  paid: boolean;
  /** How the arrival was settled and when, or null while it is not. */
  arrival: { how: 'confirmed' | 'presumed'; at: string } | null;
}

/**
 * A stay's arrival as its traveller, or its host side, reads it: when the traveller may arrive (an ISO instant, and the listing's
 * time zone to read it in), the instructions to get in (null when the host side wrote none), and how the arrival was settled.
 * `confirmable` says whether the reader may confirm the arrival now.
 */
export interface ArrivalInstructionsView {
  bookingId: string;
  checkIn: string;
  arrivesAt: string;
  timeZone: string;
  instructions: string | null;
  /** The host's local tips (restaurants, transport, what to see nearby), under the same rule as the instructions; null when none. */
  localTips: string | null;
  arrival: { how: 'confirmed' | 'presumed'; at: string } | null;
  confirmable: boolean;
  /** What binds an approval to confirming this arrival (ADR 100): request_approval is asked with it. */
  digest: string;
}

/** One change of a booking's state as its history shows it: where it became, who made it (null for nobody), and when. */
export interface BookingHistoryEntry {
  status: BookingHistoryStatus;
  by: string | null;
  at: string;
}

/**
 * One version of a booking's conditions as a screen reads it: the conditions it was under, from `since`, brought by `by`
 * (the traveller who booked, or the traveller who changed the dates). Never changed once it is there (ADR 28).
 */
export interface ConditionsVersionView {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  total: number;
  /** The currency every amount is in, ISO 4217 (ADR 86). */
  currency: string;
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/** A booking's conditions with the parties that may read them. */
export interface BookingConditionsView {
  listingId: string;
  travellerId: string;
  hostId: string;
  /** Oldest first, from version 1. */
  versions: ConditionsVersionView[];
}

/** A booking's history with the parties that may read it. */
export interface BookingHistoryView {
  travellerId: string;
  hostId: string;
  /** Oldest first. */
  entries: BookingHistoryEntry[];
}

/**
 * A booking's payment as a screen reads it (ADR 32): `due` until it is paid, `pending` while a payment is under way at the
 * provider, `requires_action` while the traveller must act at the bank (ADR 33), `paid` once Payments says so. `amount` is what
 * the booking owes, in cents; `fee` is what the provider took for the payment, and is 0 until it is paid. `actionUrl` is the
 * page the traveller acts on, present only while the payment requires their action.
 */
export interface PaymentStatusView {
  status: 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';
  amount: number;
  fee: number;
  actionUrl?: string;
  /** When the payment is due by, an ISO instant, as Booking decided it at confirmation (ADR 34). */
  dueBy?: string;
  /** What has been refunded to the traveller so far, in cents; 0 until the provider says a refund was made (ADR 35). */
  refunded: number;
  /** The refund Payments owes for the payment, when one is: its amount and where it is. Read for the booking's `refund`, not shown here. */
  refund?: { amount: number; status: RefundStatus };
  /** True only when the provider said the payment succeeded: a payment the host declared paid directly is never verified (ADR 40). */
  verified: boolean;
  /** True while the traveller's bank disputes the payment: its payout is held until the dispute closes (ADR 43). */
  disputed: boolean;
  /** How the payment's dispute closed, once it has closed; absent while it is open or none has been (ADR 43). */
  dispute?: { outcome: 'won' | 'lost' };
  /** The traveller's proof of a direct transfer and where the host side's check of it is; null while none was sent (feature 73). */
  transfer: TransferStatusView | null;
}

/**
 * A proof of a direct transfer as a booking shows it: `proof-sent` while the host side checks, `unconfirmed` once nobody did within
 * the time Payments gives, `confirmed-by-host` or `contested` once the host side said. `at` is when the proof was sent. The proof is
 * the traveller's word: nothing here makes the payment verified (feature 73).
 */
export interface TransferStatusView {
  status: 'proof-sent' | 'confirmed-by-host' | 'contested' | 'unconfirmed';
  proof: { id: string; name: string; type: string; size: number };
  at: string;
}

/**
 * The intention of a change of dates, prepared before the person's approval is asked (ADR 100): the stay the booking would become,
 * priced as the command would price it today, beside what it costs now, and the digest that binds an approval to it.
 */
export interface DateChangePreviewView {
  bookingId: string;
  /** The new check-in and check-out, YYYY-MM-DD. */
  checkIn: string;
  checkOut: string;
  nights: number;
  /** The lines of the new stay, and the price of each of its nights before any discount, as a quote for it would show them. */
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  /** What the booking would cost, in cents, in its currency. */
  total: number;
  currency: string;
  /** The booking as it is: its dates and what it costs now. */
  currentCheckIn: string;
  currentCheckOut: string;
  currentTotal: number;
  /** What more (or less, negative) the booking would owe: total minus currentTotal. */
  difference: number;
  /** What binds an approval of this change: a SHA-256 of the booking as it is, the new dates and the new total. */
  digest: string;
}

/**
 * Where a host's confirmed stays came from in one month (the direct-channel storm): the month the stays check in, as `YYYY-MM`, the
 * source they were booked from, how many bookings, and how many nights they hold.
 */
export interface MonthlyBookingSource {
  month: string;
  source: BookingSourceName;
  bookings: number;
  nights: number;
}
