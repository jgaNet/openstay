import type { CancellationPolicy } from '../listings/listing';
import type { HouseRules } from '../listings/house-rules';
import type { NightlyPrice, QuoteLine } from '../quotes/quote';

/**
 * `requested`: a request waiting for its host, holding its nights until it is decided or expires. `confirmed`: the stay
 * is booked. `declined`: the host said no, and the nights are free. `expired`: no decision came in time, and the nights
 * are free. `cancelled`: a confirmed stay that was cancelled, and its nights are free. `lapsed`: a confirmed stay that was
 * not paid by its payment deadline, and its nights are free.
 */
export const BOOKING_STATUSES = ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Who cancelled a booking: the traveller who made it, or the host of its listing. */
export const CANCELLED_BY = ['traveller', 'host'] as const;
export type CancelledBy = (typeof CANCELLED_BY)[number];

/** When a booking was cancelled, by whom, and how much of what was paid for it is owed back. */
export interface Cancellation {
  readonly by: CancelledBy;
  readonly at: string;
  readonly refundable: number;
}

/**
 * What is owed back after a cancellation, in cents, and where it stands: `owed` until OpenStay has asked the provider for it,
 * `pending` while the provider works on the refund, and `refunded` once the provider says it succeeded.
 */
export interface Refund {
  readonly amount: number;
  readonly status: 'owed' | 'pending' | 'refunded';
}

/**
 * A refund of a booking, as its refunds list shows it: a cancellation's, which names no reason and no account, or a host's,
 * which names both. `status` is as a booking's refund's is.
 */
export interface BookingRefund {
  readonly id: string;
  readonly amount: number;
  readonly reason: string | null;
  readonly by: string | null;
  readonly status: Refund['status'];
  readonly at: string;
}

/**
 * A stay that is booked, or requested. It keeps what its quote showed: the cancellation policy and the house rules,
 * whatever the listing says afterwards. Its dates, lines and total are those of its quote, or of the new dates its
 * traveller changed them to, priced at the listing's terms then. A waiting request also says when it expires; a
 * cancelled booking says how it was cancelled and what is owed back.
 */
export interface Booking {
  readonly id: string;
  readonly listingId: string;
  readonly travellerId: string;
  readonly hostId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  /** The price of each night of the stay, in date order, before any discount: those of its quote, or of its new dates. */
  readonly nightlyPrices: readonly NightlyPrice[];
  readonly lines: readonly QuoteLine[];
  readonly total: number;
  readonly cancellationPolicy: CancellationPolicy;
  /** The house rules its quote showed, whatever the listing says afterwards. */
  readonly houseRules: HouseRules;
  readonly status: BookingStatus;
  /** When a waiting request expires. Only a `requested` booking has it. */
  readonly expiresAt?: string;
  /** Only a `cancelled` booking has it. */
  readonly cancellation?: Cancellation;
  /** Only a `cancelled` booking has it. */
  readonly refund?: Refund;
}
