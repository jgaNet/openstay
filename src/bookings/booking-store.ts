import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
import { nightsBetween } from '../listings/dates';
import type { HouseRules } from '../listings/house-rules';
import type { CancellationPolicy } from '../listings/listing';
import type { Quote, QuoteLine } from '../quotes/quote';
import type { Booking, BookingRefund, BookingStatus, Cancellation, CancelledBy } from './booking';
import { conditionsOf, recordConditions, type Conditions } from './booking-conditions';
import { historyOf, type HistoryEntry, recordChange } from './booking-history';
import { recordNotice } from '../notices/notice-store';
import { type NewHostRefund, RefundStore } from '../payments/refund-store';
import { dueByOf, settleBookings } from './lapse';
import { cancellationRefundId, refundOf } from './booking-refund';

interface BookingRow {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  status: BookingStatus;
  expires_at: string | null;
  cancelled_by: CancelledBy | null;
  cancelled_at: string | null;
  refundable: number | null;
  house_rules: string;
  confirmed_at: string | null;
}

/**
 * What a booking is made of: the quote it is made from, who made it, and the key the traveller sent, if any. With
 * `requestExpiresAt` it is a request, waiting until then for its host; without it, the stay is confirmed at once.
 */
export interface NewBooking {
  readonly quote: Quote;
  readonly travellerId: string;
  readonly hostId: string;
  readonly idempotencyKey?: string;
  readonly requestExpiresAt?: string;
}

function toBooking(row: BookingRow): Booking {
  const booking: Booking = {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: JSON.parse(row.house_rules) as HouseRules,
    status: row.status,
  };
  if (row.status === 'requested' && row.expires_at !== null) {
    return { ...booking, expiresAt: row.expires_at };
  }
  if (row.status === 'cancelled' && row.cancelled_by !== null && row.cancelled_at !== null && row.refundable !== null) {
    return { ...booking, cancellation: { by: row.cancelled_by, at: row.cancelled_at, refundable: row.refundable } };
  }
  return booking;
}

/**
 * Reads and writes bookings, and the nights they take, in the database. A booking is written once; after that its status
 * changes, when its request is accepted, declined, expires, its stay is cancelled or it lapses unpaid, and its stay changes
 * when its traveller changes its dates. Each change is also kept in the booking's history, in the same transaction. Every
 * read first settles the bookings with the time (see `settleBookings`), with `paymentTtlSeconds` the time a confirmed
 * booking has to be paid in.
 */
export class BookingStore {
  private readonly refunds: RefundStore;

  constructor(
    private readonly db: DatabaseSync,
    private readonly paymentTtlSeconds: number,
  ) {
    this.refunds = new RefundStore(db);
  }

  /** The booking as it is read: a cancelled one with where its refund stands, as the provider's refunds say. */
  private view(row: BookingRow): Booking {
    const booking = toBooking(row);
    if (booking.cancellation === undefined) {
      return booking;
    }
    const refund = refundOf(booking.cancellation.refundable, booking.total, this.refunds.automaticTotals(booking.id));
    return { ...booking, refund };
  }

  /** The amount the provider has refunded of the booking's payments so far, of either kind, in cents. */
  refundedOf(id: string): number {
    return this.refunds.totals(id).refunded;
  }

  /** The total of the host refunds of the payment `paymentId`, in cents, whatever their status. */
  hostAmountOn(paymentId: string): number {
    return this.refunds.hostAmountOn(paymentId);
  }

  /** The total of the host refunds of the booking `id`, in cents, whatever their status. */
  hostAmountOf(id: string): number {
    return this.refunds.hostAmountOf(id);
  }

  /**
   * Keeps a refund a host asked for, owed until the provider takes it. Call it inside `transaction`, once the refund is
   * checked against what the booking was paid.
   */
  addHostRefund(refund: Omit<NewHostRefund, 'id' | 'createdAt'>): string {
    const id = randomUUID();
    this.refunds.addHost({ ...refund, id, createdAt: new Date().toISOString() });
    return id;
  }

  /**
   * The refunds of the booking `id`, the oldest first: its cancellation's, when it was cancelled, under the id that
   * `cancellationRefundId` gives, and each host refund. An empty list for no booking.
   */
  refundsOf(id: string): BookingRefund[] {
    this.settle();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    if (row === undefined) {
      return [];
    }
    const booking = this.view(row);
    const entries: BookingRefund[] = [];
    if (booking.cancellation !== undefined && booking.refund !== undefined) {
      entries.push({
        id: cancellationRefundId(id),
        amount: booking.refund.amount,
        reason: null,
        by: null,
        status: booking.refund.status,
        at: booking.cancellation.at,
      });
    }
    for (const host of this.refunds.hostRefunds(id)) {
      entries.push({
        id: host.id,
        amount: host.amount,
        reason: host.reason,
        by: host.byAccountId,
        status: host.status,
        at: host.createdAt,
      });
    }
    // ISO times of the same form sort as they are in time; a tie keeps the cancellation first.
    return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  /** Brings the bookings up to date with the time: expires the requests and lapses the unpaid bookings that are due. */
  settle(): void {
    settleBookings(this.db, this.paymentTtlSeconds);
  }

  /**
   * The time the booking owes its payment by, when it is confirmed or lapsed: `PAYMENT_TTL_SECONDS` after its confirmation.
   * Undefined for any other booking.
   */
  dueBy(booking: Booking): string | undefined {
    if (booking.status !== 'confirmed' && booking.status !== 'lapsed') {
      return undefined;
    }
    const row = this.db.prepare('SELECT confirmed_at FROM bookings WHERE id = ?').get(booking.id) as
      { confirmed_at: string | null } | undefined;
    return row?.confirmed_at == null ? undefined : dueByOf(row.confirmed_at, this.paymentTtlSeconds);
  }

  /**
   * Runs `work` in one write transaction, so that what `work` checks about the nights, the listing and the keys is still
   * true when it writes. Within it, `create` may throw a unique violation when a night was taken in the meantime.
   */
  transaction<T>(work: () => T): T {
    return transaction(this.db, work);
  }

  /**
   * Keeps the booking and takes each of its nights, and returns its id. A request takes its nights until it is decided
   * or expires. Call it inside `transaction`. A night already booked for the listing makes it throw a unique violation,
   * and then nothing is kept.
   */
  create(booking: NewBooking): string {
    this.settle();
    const id = randomUUID();
    const { quote } = booking;
    const createdAt = new Date().toISOString();
    const isRequest = booking.requestExpiresAt !== undefined;
    this.db
      .prepare(
        `INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, lines, total,
                               cancellation_policy, status, idempotency_key, created_at, expires_at, house_rules, confirmed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        quote.id,
        quote.listingId,
        booking.travellerId,
        booking.hostId,
        quote.checkIn,
        quote.checkOut,
        quote.guests,
        JSON.stringify(quote.lines),
        quote.total,
        quote.cancellationPolicy,
        isRequest ? 'requested' : 'confirmed',
        booking.idempotencyKey ?? null,
        createdAt,
        booking.requestExpiresAt ?? null,
        JSON.stringify(quote.houseRules),
        // A stay confirmed at once is confirmed when it is made; a request is confirmed when its host accepts it.
        isRequest ? null : createdAt,
      );
    // A request is made by its traveller; a stay confirmed at once is made by nobody.
    recordChange(this.db, id, isRequest ? 'requested' : 'confirmed', isRequest ? booking.travellerId : null, createdAt);
    recordConditions(this.db, id, booking.travellerId, createdAt);
    // The host is told of every new booking, once: a request, or a stay confirmed at once.
    recordNotice(
      this.db,
      { bookingId: id, hostId: booking.hostId, kind: isRequest ? 'booking-requested' : 'booking-confirmed' },
      createdAt,
    );
    const takeNight = this.db.prepare('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const night of nightsBetween(quote.checkIn, quote.checkOut)) {
      takeNight.run(quote.listingId, night, id);
    }
    return id;
  }

  /**
   * Confirms a waiting request, made by `by`: the stay is booked, and keeps its nights. Its payment deadline counts from
   * now. Call it inside `transaction`.
   */
  confirm(id: string, by: string): void {
    const at = new Date().toISOString();
    this.db.prepare("UPDATE bookings SET status = 'confirmed', confirmed_at = ? WHERE id = ?").run(at, id);
    recordChange(this.db, id, 'confirmed', by, at);
  }

  /** Declines a waiting request, made by `by`: its nights are free again. Call it inside `transaction`. */
  decline(id: string, by: string): void {
    this.db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    this.db.prepare("UPDATE bookings SET status = 'declined' WHERE id = ?").run(id);
    recordChange(this.db, id, 'declined', by, new Date().toISOString());
  }

  /**
   * Moves a confirmed booking to the stay `stay` by `by`: the nights it held and no longer keeps are free, the nights of
   * the new stay are its own, and its dates, lines and total are the new stay's. Its status does not change. Call it
   * inside `transaction`: a night another booking holds makes it throw a unique violation, and then nothing is kept.
   */
  changeDates(
    id: string,
    stay: { listingId: string; checkIn: string; checkOut: string; lines: readonly QuoteLine[]; total: number },
    by: string,
  ): void {
    this.db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    this.db
      .prepare('UPDATE bookings SET check_in = ?, check_out = ?, lines = ?, total = ? WHERE id = ?')
      .run(stay.checkIn, stay.checkOut, JSON.stringify(stay.lines), stay.total, id);
    const takeNight = this.db.prepare('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const night of nightsBetween(stay.checkIn, stay.checkOut)) {
      takeNight.run(stay.listingId, night, id);
    }
    const at = new Date().toISOString();
    recordChange(this.db, id, 'changed', by, at);
    recordConditions(this.db, id, by, at);
  }

  /**
   * Cancels a confirmed booking, made by `by`: its nights are free again, and the cancellation, with what is owed back, is
   * kept. Call it inside `transaction`.
   */
  cancel(id: string, cancellation: Cancellation, by: string): void {
    this.db.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
    this.db
      .prepare(
        "UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?",
      )
      .run(cancellation.by, cancellation.at, cancellation.refundable, id);
    recordChange(this.db, id, 'cancelled', by, cancellation.at);
  }

  find(id: string): Booking | undefined {
    this.settle();
    const row = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
    return row && this.view(row);
  }

  /** The changes of a booking's state, the oldest first. */
  history(id: string): HistoryEntry[] {
    this.settle();
    return historyOf(this.db, id);
  }

  /** The versions of a booking's conditions, the oldest first. */
  conditions(id: string): Conditions[] {
    return conditionsOf(this.db, id);
  }

  /** The booking the traveller made with `key`, if there is one. Keys are the traveller's own: another's are not seen. */
  findByIdempotencyKey(travellerId: string, key: string): Booking | undefined {
    this.settle();
    const row = this.db
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
      .get(travellerId, key) as BookingRow | undefined;
    return row && this.view(row);
  }

  /** The traveller's bookings, the most recently made first. */
  listByTraveller(travellerId: string): Booking[] {
    this.settle();
    const rows = this.db
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(travellerId) as unknown as BookingRow[];
    return rows.map(row => this.view(row));
  }

  /**
   * The requested and confirmed bookings of a host's listings whose stay shares a night with the nights from `from` up to
   * the night before `to`, in check-in order, then by listing, then by booking id. Declined, expired and cancelled bookings
   * are left out, as their nights are free.
   */
  listForHost(hostId: string, from: string, to: string): Booking[] {
    this.settle();
    const rows = this.db
      .prepare(
        `SELECT * FROM bookings
         WHERE host_id = ? AND status IN ('requested', 'confirmed') AND check_in < ? AND check_out > ?
         ORDER BY check_in ASC, listing_id ASC, id ASC`,
      )
      .all(hostId, to, from) as unknown as BookingRow[];
    return rows.map(row => this.view(row));
  }

  /** The bookings of a listing, the most recently made first. */
  listByListing(listingId: string): Booking[] {
    this.settle();
    const rows = this.db
      .prepare('SELECT * FROM bookings WHERE listing_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(listingId) as unknown as BookingRow[];
    return rows.map(row => this.view(row));
  }
}
