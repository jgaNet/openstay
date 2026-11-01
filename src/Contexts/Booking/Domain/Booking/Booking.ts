import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  BookingNotConfirmed,
  ListingNotPublished,
  NotABookingParty,
  NotTheBookingHost,
  QuoteExpired,
  RequestExpired,
  RequestNotWaiting,
} from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import {
  BookingCancelledEvent,
  BookingConfirmedEvent,
  BookingDeclinedEvent,
  BookingRequestAcceptedEvent,
  BookingRequestedEvent,
  BookingRequestExpiredEvent,
} from '@Contexts/Booking/Domain/Booking/Events/BookingEvents';
import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { QUOTE_LINE_FOR, QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';
import { CancelledBy, refundableOf } from '@Contexts/Booking/Domain/Booking/Refundable';

export const BOOKING_STATUSES = ['confirmed', 'requested', 'declined', 'expired', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const BOOKING_MODES = ['instant', 'request'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

/** What the repository stores of a booking, and rebuilds it from. */
export interface BookingSnapshot {
  id: string;
  quoteId: string;
  travellerId: string;
  hostId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  cancellationPolicy: string;
  status: BookingStatus;
  bookedAt: string;
  /** When a request is expired if its host has not decided it; null for a booking confirmed at once. */
  expiresAt: string | null;
  idempotencyKey: string | null;
  /** Who cancelled a cancelled booking, when, and what is refundable of it; null for any other. */
  cancellation: Cancellation | null;
  /** What is owed back of a cancelled booking; `refunded` only a payment will reach. Null for any other. */
  refund: Refund | null;
  version: number;
}

/** Who cancelled a booking, when, and what is refundable of it, in cents. */
export interface Cancellation {
  by: CancelledBy;
  at: string;
  refundable: number;
}

/**
 * What is owed back of a cancelled booking (storm hot spot: not a payment, a state of the booking). It
 * is `owed`; `refunded` is a different thing, which only a payment will reach.
 */
export interface Refund {
  amount: number;
  status: 'owed' | 'refunded';
}

/**
 * One change of a booking's state (storm booking-history): what it became, the account that made it —
 * null when nobody acted (a request that expired, a booking the application confirmed at once) — and when.
 */
export interface StatusChange {
  status: BookingStatus;
  by: string | null;
  at: string;
}

/**
 * The states in which each party sees the other's email (storm booking-history): once the stay was agreed.
 * A cancelled booking was confirmed before (only a confirmed booking is cancelled); a request, waiting,
 * declined or expired, never shows it.
 */
export const CONTACT_SHOWN_IN: readonly string[] = ['confirmed', 'cancelled'];

/** The listing a booking is made at, as Booking reads it when the stay is booked. */
export interface BookableListing {
  id: string;
  hostId: string;
  status: string;
  /** `instant`, a booking confirmed at once, or `request`, which its host decides (storm request-to-book). */
  bookingMode: BookingMode;
}

/**
 * A stay a traveller booked (storm hot spot: its own aggregate, not part of the calendar — a listing's
 * bookings grow without bound). It keeps everything its quote showed — the lines, the total, the
 * policy — whatever the listing says afterwards, and the key the traveller sent it with, so that the
 * same request sent again answers it instead of booking twice.
 */
export class Booking extends AggregateRoot {
  #changes: StatusChange[] = [];

  private constructor(
    id: Id,
    readonly quoteId: string,
    readonly travellerId: Id,
    readonly hostId: string,
    readonly listingId: string,
    readonly stay: Stay,
    readonly guests: number,
    private readonly _lines: QuoteLine[],
    readonly cancellationPolicy: string,
    private _status: BookingStatus,
    readonly bookedAt: Date,
    readonly expiresAt: Date | null,
    readonly idempotencyKey: string | null,
    private _cancellation: Cancellation | null,
    private _refund: Refund | null,
    version: number,
  ) {
    super(id, version);
  }

  get lines(): QuoteLine[] {
    return this._lines.map(line => ({ ...line }));
  }

  get total(): number {
    return this._lines.reduce((sum, { amount }) => sum + amount, 0);
  }

  get nights(): string[] {
    return this.stay.nights;
  }

  get status(): BookingStatus {
    return this._status;
  }

  /**
   * The changes of its state made since it was read, the oldest first: the repository writes them with
   * the state, in the same transaction, into the booking's history (a read model). Rebuilt, it has none.
   */
  get changes(): StatusChange[] {
    return this.#changes.map(change => ({ ...change }));
  }

  private changed(status: BookingStatus, by: string | null, at: Date): void {
    this._status = status;
    this.#changes.push({ status, by, at: at.toISOString() });
  }

  get cancellation(): Cancellation | null {
    return this._cancellation ? { ...this._cancellation } : null;
  }

  get refund(): Refund | null {
    return this._refund ? { ...this._refund } : null;
  }

  /**
   * Its traveller or its listing's host cancels a confirmed booking, once: the cancellation says what is
   * refundable under the policy the booking was made with, and that much is owed back — nothing was paid,
   * so nothing is refunded. Its nights are the calendar's to free, in the same transaction. The time is a
   * parameter; the days before the check-in count from its date, in UTC.
   */
  cancel(by: Id, now: Date = new Date()): IResult<void> {
    const who: CancelledBy | null =
      by.value === this.travellerId.value ? 'traveller' : by.value === this.hostId ? 'host' : null;
    if (!who) return Result.fail(new NotABookingParty(this._id.value));
    if (this._status !== 'confirmed') return Result.fail(new BookingNotConfirmed(this._id.value, this._status));
    const refundable = refundableOf({
      lines: this._lines,
      policy: this.cancellationPolicy,
      by: who,
      checkIn: this.stay.value.checkIn,
      now,
    });
    this.changed('cancelled', by.value, now);
    this._cancellation = { by: who, at: now.toISOString(), refundable };
    this._refund = { amount: refundable, status: 'owed' };
    this.record(
      BookingCancelledEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        hostId: this.hostId,
        travellerId: this.travellerId.value,
        cancelledBy: who,
        cancelledAt: this._cancellation.at,
        cancellationPolicy: this.cancellationPolicy,
        total: this.total,
        refundable,
      }),
    );
    return Result.ok();
  }

  /** A request still waiting for its host at that time; one whose time has passed is expired, acted on or not. */
  isWaitingAt(now: Date): boolean {
    return this._status === 'requested' && !!this.expiresAt && now.getTime() < this.expiresAt.getTime();
  }

  /** The host accepts a request still waiting: the booking is confirmed. */
  accept(by: Id, now: Date = new Date()): IResult<void> {
    const decidable = this.decidableBy(by, now);
    if (decidable.isFailure()) return decidable;
    this.changed('confirmed', by.value, now);
    this.record(
      BookingRequestAcceptedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        hostId: this.hostId,
        travellerId: this.travellerId.value,
        acceptedAt: now.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** The host declines a request still waiting: its nights are the calendar's to free, in the same transaction. */
  decline(by: Id, now: Date = new Date()): IResult<void> {
    const decidable = this.decidableBy(by, now);
    if (decidable.isFailure()) return decidable;
    this.changed('declined', by.value, now);
    this.record(
      BookingDeclinedEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        hostId: this.hostId,
        travellerId: this.travellerId.value,
        declinedAt: now.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * By nobody: a request whose time has passed is expired (the sweep, storm hot spot). It already reads
   * as expired; this writes it down, so that its nights are freed and its history says so. Refused for
   * a booking that is not a request past its time.
   */
  expire(now: Date = new Date()): IResult<void> {
    if (this._status !== 'requested') return Result.fail(new RequestNotWaiting(this._id.value, this._status));
    if (this.isWaitingAt(now)) return Result.fail(new RequestNotWaiting(this._id.value, 'requested'));
    this.changed('expired', null, this.expiresAt!);
    this.record(
      BookingRequestExpiredEvent.set({
        bookingId: this._id.value,
        listingId: this.listingId,
        hostId: this.hostId,
        travellerId: this.travellerId.value,
        expiredAt: this.expiresAt!.toISOString(),
      }),
    );
    return Result.ok();
  }

  private decidableBy(by: Id, now: Date): IResult<void> {
    if (by.value !== this.hostId) return Result.fail(new NotTheBookingHost(this._id.value));
    if (this._status !== 'requested') return Result.fail(new RequestNotWaiting(this._id.value, this._status));
    if (!this.isWaitingAt(now)) return Result.fail(new RequestExpired(this._id.value, this.expiresAt!.toISOString()));
    return Result.ok();
  }

  /**
   * Books the stay of a quote: confirmed at once at a listing booked `instant`, a request its host
   * decides within `requestTtlSeconds` at a listing booked `request` (the mode as it is now; a request
   * made stays a request whatever the mode becomes). Refused when the quote is no longer valid or the
   * listing no longer published. Whose quote it is, and whether its nights are still free, are the
   * domain service's and the calendar's to say. The time is a parameter.
   */
  static book({
    quote,
    listing,
    requestTtlSeconds,
    idempotencyKey = null,
    now = new Date(),
  }: {
    quote: Quote;
    listing: BookableListing;
    requestTtlSeconds: number;
    idempotencyKey?: string | null;
    now?: Date;
  }): IResult<Booking> {
    if (now.getTime() > quote.validUntil.getTime()) {
      return Result.fail(new QuoteExpired(quote._id.value, quote.validUntil.toISOString()));
    }
    if (listing.status !== 'published') return Result.fail(new ListingNotPublished(listing.id));
    const requested = listing.bookingMode === 'request';

    const booking = new Booking(
      Id.generate(),
      quote._id.value,
      quote.travellerId,
      listing.hostId,
      quote.listingId,
      quote.stay,
      quote.guests,
      quote.lines,
      quote.cancellationPolicy,
      requested ? 'requested' : 'confirmed',
      now,
      requested ? new Date(now.getTime() + requestTtlSeconds * 1000) : null,
      idempotencyKey || null,
      null,
      null,
      0,
    );
    const made = {
      bookingId: booking._id.value,
      quoteId: booking.quoteId,
      travellerId: booking.travellerId.value,
      hostId: booking.hostId,
      listingId: booking.listingId,
      ...booking.stay.value,
      guests: booking.guests,
      lines: booking.lines,
      total: booking.total,
      cancellationPolicy: booking.cancellationPolicy,
    };
    // A request is made by its traveller; a booking confirmed at once, by nobody: the application did.
    booking.#changes.push({
      status: booking._status,
      by: requested ? booking.travellerId.value : null,
      at: now.toISOString(),
    });
    if (requested) {
      booking.record(BookingRequestedEvent.set({ ...made, expiresAt: booking.expiresAt!.toISOString() }));
    } else {
      booking.record(BookingConfirmedEvent.set(made));
    }
    return Result.ok(booking);
  }

  static fromSnapshot(s: BookingSnapshot): Booking {
    const stay = Stay.create(s.checkIn, s.checkOut);
    const linesValid =
      Array.isArray(s.lines) &&
      s.lines.every(line => QUOTE_LINE_FOR.includes(line.for) && Number.isInteger(line.amount));
    if (
      stay.isFailure() ||
      !linesValid ||
      !s.id ||
      !s.travellerId ||
      !s.hostId ||
      !s.listingId ||
      !BOOKING_STATUSES.includes(s.status) ||
      (s.status === 'requested' && !s.expiresAt) ||
      (s.status === 'cancelled') !== !!s.cancellation ||
      (s.status === 'cancelled') !== !!s.refund ||
      (s.cancellation && !['traveller', 'host'].includes(s.cancellation.by)) ||
      (s.refund && !['owed', 'refunded'].includes(s.refund.status)) ||
      !Number.isInteger(s.guests)
    ) {
      throw new Error(`Corrupted booking snapshot ${s.id}`);
    }
    return new Booking(
      new Id(s.id),
      s.quoteId,
      new Id(s.travellerId),
      s.hostId,
      s.listingId,
      stay.data,
      s.guests,
      s.lines,
      s.cancellationPolicy,
      s.status,
      new Date(s.bookedAt),
      s.expiresAt ? new Date(s.expiresAt) : null,
      s.idempotencyKey,
      s.cancellation ? { ...s.cancellation } : null,
      s.refund ? { ...s.refund } : null,
      s.version,
    );
  }

  toSnapshot(): BookingSnapshot {
    return {
      id: this._id.value,
      quoteId: this.quoteId,
      travellerId: this.travellerId.value,
      hostId: this.hostId,
      listingId: this.listingId,
      ...this.stay.value,
      guests: this.guests,
      lines: this.lines,
      cancellationPolicy: this.cancellationPolicy,
      status: this._status,
      bookedAt: this.bookedAt.toISOString(),
      expiresAt: this.expiresAt?.toISOString() ?? null,
      idempotencyKey: this.idempotencyKey,
      cancellation: this.cancellation,
      refund: this.refund,
      version: this.version,
    };
  }
}
