import { randomUUID } from 'node:crypto';
import type { Account } from '../accounts/accounts';
import { Database, inWriteTransaction } from '../database';
import { accessToListing } from '../organisations/access';
import { dayOf, todayAsDay } from '../dates';
import { nightsOf, parseCalendarRange } from '../listings/calendar';
import { requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import { CancellationPolicy, Listings } from '../listings/listings';
import { HouseRules, houseRulesOf } from '../listings/house-rules';
import { checkStayTerms, NightlyPrice, parseStayDates, QuoteLine, Quotes, stayPricing } from '../quotes/quotes';
import { endHoldsUsedBy } from '../holds/holds';
import { useOfPromotionCode } from '../listings/promotion-codes';
import { secondsFromEnvironment } from '../seconds';
import { Cancellation, CancelledBy, Refund, refundableOf } from './cancellation';
import { releaseExpiredRequests } from './expiry';
import { DEFAULT_PAYMENT_TTL_SECONDS, paymentDueBy, releaseLapsedBookings } from './lapse';
import { BookingEvent, readBookingHistory, recordBookingEvent } from './history';
import { BookingConditions, keepBookingConditions, readBookingConditions } from './conditions';
import { Notices } from '../notices/notices';
import { BookingPayment, bookingPaymentOf, hasPaymentUnderWayOrPaid } from '../payments/booking-payments';
import { refundStatusOf } from '../payments/refunds';

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export const DEFAULT_BOOKING_REQUEST_TTL_SECONDS = 86400;

/**
 * How long a request waits for its host, from `BOOKING_REQUEST_TTL_SECONDS`. Unset or empty is the default. Anything
 * else that is not a whole number of seconds, 1 or more, stops the application from starting.
 */
export function bookingRequestTtlFromEnvironment(value: string | undefined): number {
  return secondsFromEnvironment('BOOKING_REQUEST_TTL_SECONDS', value, DEFAULT_BOOKING_REQUEST_TTL_SECONDS);
}

/**
 * Where a booking stands. `requested` is a stay waiting for its host; `confirmed` and `declined` are what the host
 * decided; `expired` is a request the host did not decide in time; `cancelled` is a confirmed booking cancelled
 * by its traveller or its host; `lapsed` is a confirmed booking its traveller did not pay for in time.
 */
export type BookingStatus = 'requested' | 'confirmed' | 'declined' | 'expired' | 'cancelled' | 'lapsed';

/** PostgreSQL's code for a unique or primary key clash: a night already held by a booking. */
const UNIQUE_VIOLATION = '23505';

/** A booking as the API answers it. It keeps what its quote showed, and never changes. */
export interface Booking {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  /** Each night of the stay in date order, at the price its quote gave it, before any discount. A change of dates replaces them. */
  nightlyPrices: NightlyPrice[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  /** The house rules and arrival and departure times its quote showed. They never change. */
  houseRules: HouseRules;
  status: BookingStatus;
  /** When a waiting request lapses. Only a request its host has not decided has it. */
  expiresAt?: string;
  /** Who cancelled the booking, when, and what is owed back. Only a cancelled booking has it. */
  cancellation?: Cancellation;
  /** The refund of a cancelled booking: what its cancellation owes back, and where that money stands. */
  refund?: Refund;
  /**
   * The other party's email, for the one who reads the booking: the host's, for its traveller, and the traveller's, for
   * its host. Only a booking that was confirmed has it, so a request that was declined or expired never shows it; nor does
   * one whose other party has closed its account.
   */
  contact?: { email: string };
  /**
   * The booking's payment: `due` while it owes its total, `pending` while a payment is under way, `requires_action` (with
   * `actionUrl`) while the provider waits for the traveller to act, `paid` once the provider says so, and `declared` when its
   * host declared it paid outside OpenStay. `verified` is true only for `paid`. A confirmed or lapsed
   * booking's payment gives `dueBy`, the time it owes its payment by. `null` for a booking that owes nothing: a request
   * waiting for its host, one declined or expired, or a lapsed booking no payment of which was made.
   */
  payment: BookingPayment | null;
}

/**
 * The `Idempotency-Key` a booking request carries, if any: 1 to 255 characters once the spaces around it are
 * dropped. Given more than once, or blank, is `400`.
 */
export function idempotencyKeyFrom(header: string | string[] | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  if (Array.isArray(header)) {
    throw new HttpError(400, 'Idempotency-Key must be given once');
  }
  const key = header.trim();
  if (key === '' || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new HttpError(400, `Idempotency-Key must have 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
  }
  return key;
}

interface BookingRow {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  lines_json: string;
  nightly_prices_json: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  house_rules_json: string;
  status: BookingStatus;
  expires_at: string | null;
  payment_due_by: string | null;
  cancelled_by: CancelledBy | null;
  cancelled_at: string | null;
  refundable: number | null;
  /** Null once that account is closed: its email is gone. */
  traveller_email: string | null;
  host_email: string | null;
}

/** Each booking with the emails of its two parties, which the contact of a confirmed booking shows, if they have one. */
const BOOKING_ROWS = `SELECT b.*, traveller.email AS traveller_email, host.email AS host_email
   FROM bookings AS b
   JOIN accounts AS traveller ON traveller.id = b.traveller_id
   JOIN accounts AS host ON host.id = b.host_id`;

/**
 * The booking as it stands at `at` (an ISO time), read by `viewer`: a waiting request whose time has passed reads as
 * expired. A booking that was confirmed, and is confirmed, cancelled or lapsed, gives the viewer the other party's email,
 * unless that account is closed: then it gives no contact at all.
 */
async function toBooking(database: Database, row: BookingRow, at: string, viewer: Account): Promise<Booking> {
  const lapsed = row.status === 'requested' && row.expires_at !== null && row.expires_at <= at;
  const status = lapsed ? 'expired' : row.status;
  const cancelled = row.status === 'cancelled';
  const confirmed = status === 'confirmed' || status === 'cancelled' || status === 'lapsed';
  const counterpartEmail = viewer.id === row.traveller_id ? row.host_email : row.traveller_email;
  // The time a confirmed or lapsed booking owed its payment by: a booking cancelled, or waiting, owes nothing of the kind.
  const owedBy = status === 'confirmed' || status === 'lapsed' ? row.payment_due_by! : undefined;
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices_json) as NightlyPrice[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: houseRulesOf(row.house_rules_json),
    status,
    ...(status === 'requested' ? { expiresAt: row.expires_at! } : {}),
    ...(cancelled
      ? {
          cancellation: { by: row.cancelled_by!, at: row.cancelled_at!, refundable: row.refundable! },
          refund: { amount: row.refundable!, status: await refundStatusOf(database, row.id) },
        }
      : {}),
    ...(confirmed && counterpartEmail !== null ? { contact: { email: counterpartEmail } } : {}),
    payment: await bookingPaymentOf(database, row.id, status, row.total, owedBy),
  };
}

function now(): string {
  return new Date().toISOString();
}

/**
 * The bookings the application holds. Booking a quote checks its nights and holds them in one transaction that
 * starts by taking the database's write lock, so two requests for the same nights, in this process or another
 * one on the same file, are never both confirmed.
 */
export class Bookings {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly quotes: Quotes,
    /** Where the notice of each new booking is written, and sent from. */
    private readonly notices: Notices,
    /** How long a request waits for its host before it expires. */
    private readonly requestTtlSeconds: number = DEFAULT_BOOKING_REQUEST_TTL_SECONDS,
    /** How long a confirmed booking has to be paid, from the time it is confirmed. */
    private readonly paymentTtlSeconds: number = DEFAULT_PAYMENT_TTL_SECONDS,
  ) {}

  /**
   * Books the stay of a quote the signed-in account was given, and returns the booking's id. A request with an
   * idempotency key that an earlier booking by this traveller carries makes no booking: it answers that booking's id.
   * Otherwise: a quote that is someone else's, or does not exist, is `404`; an expired quote, a listing that is
   * no longer published, or a night that is blocked, booked, or held by someone else, is `409`. A missing `quoteId` is `400`.
   * On a listing in `request` mode the booking is `requested`: its nights are held until its host decides, or
   * until the request expires.
   */
  async create(actor: Account, body: unknown, idempotencyKey: string | undefined): Promise<string> {
    const quoteId = requireString(requireObject(body), 'quoteId');
    const id = await this.inTransaction(async () => {
      if (idempotencyKey !== undefined) {
        const earlier = await this.database.get<{ id: string }>(
          'SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?',
          [actor.id, idempotencyKey],
        );
        if (earlier !== undefined) {
          return earlier.id;
        }
      }

      const quote = await this.quotes.read(actor, quoteId);
      if (Date.parse(quote.validUntil) <= Date.now()) {
        throw new HttpError(409, 'the quote is no longer valid');
      }
      const listing = (await this.listings.find(quote.listingId))!;
      if (listing.status !== 'published') {
        throw new HttpError(409, 'the listing is no longer published');
      }
      // The traveller's own holds do not take their nights: a hold is for the booking that uses it.
      if (
        await this.listings.hasUnavailableNight(listing.id, quote.checkIn, quote.checkOut, { exceptHolderId: actor.id })
      ) {
        throw new HttpError(409, 'one of the nights has been taken');
      }
      // A quote that kept a promotion code takes one use of it: refused, with the whole booking, when none is left.
      if (quote.code !== null) {
        await useOfPromotionCode(this.database, listing.id, quote.code);
      }

      const id = randomUUID();
      const created = now();
      const requested = listing.bookingMode === 'request';
      const expiresAt = requested ? new Date(Date.now() + this.requestTtlSeconds * 1000).toISOString() : null;
      // A booking confirmed at once owes its payment from now; a request owes nothing until its host accepts it.
      const dueBy = requested ? null : paymentDueBy(new Date(created), this.paymentTtlSeconds);
      await this.database.run(
        `INSERT INTO bookings
           (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines_json,
            nightly_prices_json, total, cancellation_policy, house_rules_json, status, expires_at, payment_due_by,
            idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          quote.id,
          listing.id,
          actor.id,
          listing.hostId,
          quote.checkIn,
          quote.checkOut,
          quote.guests,
          quote.nights,
          JSON.stringify(quote.lines),
          JSON.stringify(quote.nightlyPrices),
          quote.total,
          quote.cancellationPolicy,
          JSON.stringify(quote.houseRules),
          requested ? 'requested' : 'confirmed',
          expiresAt,
          dueBy,
          idempotencyKey ?? null,
          created,
        ],
      );
      await this.holdNights(listing.id, id, quote.checkIn, quote.checkOut, quote.nights);
      // A hold of this traveller that shares a night with the stay is used up by it.
      await endHoldsUsedBy(this.database, actor.id, listing.id, quote.checkIn, quote.checkOut);
      // A request starts as the traveller's change; a booking confirmed at once has no one who made it.
      await recordBookingEvent(
        this.database,
        id,
        requested ? { status: 'requested', by: actor.id, at: created } : { status: 'confirmed', by: null, at: created },
      );
      // The booking's own conditions, the first version: brought by its traveller, as the quote gave them.
      await keepBookingConditions(this.database, id, {
        since: created,
        by: actor.id,
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        guests: quote.guests,
        lines: quote.lines,
        total: quote.total,
        cancellationPolicy: quote.cancellationPolicy,
        houseRules: quote.houseRules,
      });
      // The host's notice is written with the booking, so the two are kept or lost together.
      await this.notices.record(id, listing.hostId, requested ? 'booking-requested' : 'booking-confirmed', created);
      return id;
    });
    // Sent only now that the booking is committed: a notice for a booking that was rolled back is never sent.
    await this.notices.wake();
    return id;
  }

  /** The booking, for the traveller who made it and the host of its listing. Anyone else is `404`. */
  async read(actor: Account, id: string): Promise<Booking> {
    await releaseLapsedBookings(this.database);
    const row = await this.visibleRow(actor, id);
    if (row === undefined) {
      throw new HttpError(404, 'no such booking');
    }
    return toBooking(this.database, row, now(), actor);
  }

  /**
   * The history of a booking, the oldest change first: each state it went to, who made the change (`null` when nobody
   * did) and when. The traveller and the host read it; anyone else is `404`. A waiting request whose time has passed is
   * expired first, so its history shows the expiry too.
   */
  async history(actor: Account, id: string): Promise<BookingEvent[]> {
    return this.inTransaction(async () => {
      await releaseExpiredRequests(this.database, new Date());
      await releaseLapsedBookings(this.database, new Date());
      if ((await this.visibleRow(actor, id)) === undefined) {
        throw new HttpError(404, 'no such booking');
      }
      return readBookingHistory(this.database, id);
    });
  }

  /**
   * The host accepts a waiting request: the booking is `confirmed`, and keeps its nights. Only the host or a manager of the listing
   * may, and only while the request waits. Anyone who can see the booking but is not its host is `403`; a booking that is
   * not waiting, or whose request has expired, is `409`. Answers the booking.
   */
  accept(actor: Account, id: string): Promise<Booking> {
    return this.decide(actor, id, 'accept');
  }

  /**
   * The host declines a waiting request: the booking is `declined`, and its nights are free again. Refusals are as
   * for `accept`. Answers the booking.
   */
  decline(actor: Account, id: string): Promise<Booking> {
    return this.decide(actor, id, 'decline');
  }

  /**
   * Cancels a confirmed booking, by its traveller or its host, and returns the booking. Its nights are free again.
   * What is owed back is set now and kept: the tourist tax in full, and of the host's lines what the booking's
   * policy allows for the days from today to check-in, or everything when the host cancels (see `refundableOf`). A paid
   * booking's refund of that amount is asked of the provider by the work nobody asks for (see `Refunds`).
   * Anyone who cannot see the booking is `404`; a booking that is not confirmed, or already cancelled, is `409`.
   */
  cancel(actor: Account, id: string): Promise<Booking> {
    return this.inTransaction(async () => {
      const at = new Date();
      await releaseLapsedBookings(this.database, at);
      const row = await this.visibleRow(actor, id);
      if (row === undefined) {
        throw new HttpError(404, 'no such booking');
      }
      // Its traveller, or those who act as its host: the host and the managers of its organisation. A viewer may not.
      const access = await accessToListing(this.database, row.listing_id, actor.id);
      if (row.traveller_id !== actor.id && access !== 'host' && access !== 'manager') {
        throw new HttpError(403, 'only its traveller or its host can cancel a booking');
      }
      if (row.status !== 'confirmed') {
        throw new HttpError(
          409,
          row.status === 'cancelled'
            ? 'the booking is already cancelled'
            : `the booking is ${row.status}, not confirmed`,
        );
      }
      const by: CancelledBy = row.traveller_id === actor.id ? 'traveller' : 'host';
      const refundable = refundableOf({
        lines: JSON.parse(row.lines_json) as QuoteLine[],
        policy: row.cancellation_policy,
        by,
        daysBeforeCheckIn: dayOf(row.check_in)! - todayAsDay(at),
      });

      await this.database.run('DELETE FROM booked_nights WHERE booking_id = ?', [id]);
      await this.database.run(
        `UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?`,
        [by, at.toISOString(), refundable, id],
      );
      await recordBookingEvent(this.database, id, { status: 'cancelled', by: actor.id, at: at.toISOString() });
      return toBooking(this.database, (await this.visibleRow(actor, id))!, at.toISOString(), actor);
    });
  }

  /**
   * Changes the dates of a confirmed booking to `checkIn` and `checkOut` (`YYYY-MM-DD`), made by its traveller, and
   * returns the booking. The new stay is checked and priced as a quote for those dates would be, at the listing's terms
   * of today, and the booking's lines, nightly prices, total and nights are replaced. The nights the booking held count as its own, so
   * a stay may keep them; the nights it does not keep are free again. Its guests, cancellation policy and house rules
   * stay its own. Its history gains a `changed` step made by the traveller, and its host is not notified again.
   * The traveller's own holds do not take the new nights, and a hold of theirs that shares a night with them is used up.
   * Anyone who cannot see the booking is `404`; its host, who can see it, is `403`. A missing date is `400`. A booking
   * that is not confirmed is `409`, as is a listing no longer published, or a night the host has blocked or another
   * booking holds, or a booking whose payment is under way, paid or declared paid. A stay refused as a quote refuses it (its dates,
   * length, booking window or arrival days) is `422`.
   */
  changeDates(actor: Account, id: string, body: unknown): Promise<Booking> {
    const fields = requireObject(body);
    const checkIn = requireString(fields, 'checkIn');
    const checkOut = requireString(fields, 'checkOut');
    return this.inTransaction(async () => {
      const at = new Date();
      await releaseExpiredRequests(this.database, at);
      await releaseLapsedBookings(this.database, at);
      const row = await this.visibleRow(actor, id);
      if (row === undefined) {
        throw new HttpError(404, 'no such booking');
      }
      if (row.traveller_id !== actor.id) {
        throw new HttpError(403, 'only its traveller can change its dates');
      }
      if (row.status !== 'confirmed') {
        throw new HttpError(409, `the booking is ${row.status}, not confirmed`);
      }
      if (await hasPaymentUnderWayOrPaid(this.database, id)) {
        throw new HttpError(409, 'the booking is being paid, is paid or is declared paid, so its dates cannot change');
      }

      const stay = parseStayDates(checkIn, checkOut, todayAsDay(at));
      const listing = (await this.listings.find(row.listing_id))!;
      if (listing.status !== 'published') {
        throw new HttpError(409, 'the listing is no longer published');
      }
      const request = { ...stay, guests: row.guests };
      checkStayTerms(listing, request, todayAsDay(at));
      if (
        await this.listings.hasUnavailableNight(listing.id, checkIn, checkOut, {
          exceptBookingId: id,
          exceptHolderId: actor.id,
        })
      ) {
        throw new HttpError(409, 'one of the nights cannot be booked');
      }

      const { lines, nightlyPrices } = await stayPricing(this.listings, listing, request, todayAsDay(at));
      const total = lines.reduce((sum, line) => sum + line.amount, 0);
      await this.database.run('DELETE FROM booked_nights WHERE booking_id = ?', [id]);
      await this.holdNights(listing.id, id, checkIn, checkOut, stay.nights);
      await this.database.run(
        'UPDATE bookings SET check_in = ?, check_out = ?, nights = ?, lines_json = ?, nightly_prices_json = ?, total = ? WHERE id = ?',
        [checkIn, checkOut, stay.nights, JSON.stringify(lines), JSON.stringify(nightlyPrices), total, id],
      );
      await endHoldsUsedBy(this.database, actor.id, listing.id, checkIn, checkOut);
      await recordBookingEvent(this.database, id, { status: 'changed', by: actor.id, at: at.toISOString() });
      // The new dates are a version of the conditions, brought by the traveller who changed them. The rest stays as it was.
      await keepBookingConditions(this.database, id, {
        since: at.toISOString(),
        by: actor.id,
        checkIn,
        checkOut,
        guests: row.guests,
        lines,
        total,
        cancellationPolicy: row.cancellation_policy,
        houseRules: houseRulesOf(row.house_rules_json),
      });
      return toBooking(this.database, (await this.visibleRow(actor, id))!, at.toISOString(), actor);
    });
  }

  /**
   * The versions of a booking's conditions, oldest first: its own first, then one for each change of its dates. The
   * traveller, the host, and anyone else who may read the booking see them all; anyone else is `404`.
   */
  async conditions(actor: Account, id: string): Promise<BookingConditions[]> {
    if ((await this.visibleRow(actor, id)) === undefined) {
      throw new HttpError(404, 'no such booking');
    }
    return readBookingConditions(this.database, id);
  }

  /** The traveller's own bookings, the most recently made first. */
  async listMine(actor: Account): Promise<Booking[]> {
    await releaseLapsedBookings(this.database);
    const rows = await this.database.all<BookingRow>(
      `${BOOKING_ROWS} WHERE b.traveller_id = ? ORDER BY b.created_at DESC, b.seq DESC`,
      [actor.id],
    );
    return Promise.all(rows.map(row => toBooking(this.database, row, now(), actor)));
  }

  /**
   * The bookings of a listing, the most recently made first. A listing the account cannot see is `404`;
   * one it can see but is not the host of is `403`.
   */
  async listForListing(actor: Account, listingId: string): Promise<Booking[]> {
    const listing = await this.listings.findReadable(listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if ((await accessToListing(this.database, listingId, actor.id)) === undefined) {
      throw new HttpError(403, 'only its host can see its bookings');
    }
    await releaseLapsedBookings(this.database);
    const rows = await this.database.all<BookingRow>(
      `${BOOKING_ROWS} WHERE b.listing_id = ? ORDER BY b.created_at DESC, b.seq DESC`,
      [listingId],
    );
    return Promise.all(rows.map(row => toBooking(this.database, row, now(), actor)));
  }

  /**
   * The bookings of every listing the signed-in host hosts whose stay shares a night with the range the query names
   * (`from` up to the night before `to`, as a calendar reads it). Only requested and confirmed bookings are listed,
   * ordered by check-in, then listing, then booking. An account that is not a host is `403`; a range that is not one
   * is `400`, as a calendar's is.
   */
  async listForHost(actor: Account, query: Record<string, unknown>): Promise<Booking[]> {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has bookings to see');
    }
    const range = parseCalendarRange(query);
    // A waiting request whose time has passed is expired first, so only the requests still waiting are listed.
    await releaseExpiredRequests(this.database, new Date());
    await releaseLapsedBookings(this.database);
    const rows = await this.database.all<BookingRow>(
      `${BOOKING_ROWS}
        WHERE b.host_id = ? AND b.status IN ('requested', 'confirmed') AND b.check_in < ? AND b.check_out > ?
        ORDER BY b.check_in, b.listing_id, b.id`,
      [actor.id, range.to, range.from],
    );
    return Promise.all(rows.map(row => toBooking(this.database, row, now(), actor)));
  }

  /**
   * The booking a signed-in account may see: its traveller's, its host's, or that of a member of the listing's
   * organisation (managers and viewers alike). Anything else is not visible.
   */
  private visibleRow(actor: Account, id: string): Promise<BookingRow | undefined> {
    return this.database.get<BookingRow>(
      `${BOOKING_ROWS}
        WHERE b.id = ? AND (b.traveller_id = ? OR b.host_id = ? OR EXISTS (
          SELECT 1 FROM listings AS l
            JOIN organisation_members AS m ON m.organisation_id = l.organisation_id
           WHERE l.id = b.listing_id AND m.account_id = ?))`,
      [id, actor.id, actor.id, actor.id],
    );
  }

  /** Accepts or declines a waiting request, in one transaction that first frees the requests that have lapsed. */
  private decide(actor: Account, id: string, decision: 'accept' | 'decline'): Promise<Booking> {
    return this.inTransaction(async () => {
      const at = new Date();
      await releaseExpiredRequests(this.database, at);
      await releaseLapsedBookings(this.database, at);
      const row = await this.visibleRow(actor, id);
      if (row === undefined) {
        throw new HttpError(404, 'no such booking');
      }
      const access = await accessToListing(this.database, row.listing_id, actor.id);
      if (access !== 'host' && access !== 'manager') {
        throw new HttpError(403, 'only its host can decide a booking');
      }
      if (row.status !== 'requested') {
        throw new HttpError(
          409,
          row.status === 'expired'
            ? 'the request has expired'
            : `the booking is ${row.status}, not waiting for its host`,
        );
      }
      if (decision === 'accept') {
        await this.database.run(
          `UPDATE bookings SET status = 'confirmed', expires_at = NULL, payment_due_by = ? WHERE id = ?`,
          [paymentDueBy(at, this.paymentTtlSeconds), id],
        );
      } else {
        await this.database.run('DELETE FROM booked_nights WHERE booking_id = ?', [id]);
        await this.database.run(`UPDATE bookings SET status = 'declined', expires_at = NULL WHERE id = ?`, [id]);
      }
      await recordBookingEvent(this.database, id, {
        status: decision === 'accept' ? 'confirmed' : 'declined',
        by: actor.id,
        at: at.toISOString(),
      });
      return toBooking(this.database, (await this.visibleRow(actor, id))!, at.toISOString(), actor);
    });
  }

  /** Holds each night of a stay for a booking. A night another booking holds is `409`. */
  private async holdNights(
    listingId: string,
    bookingId: string,
    checkIn: string,
    checkOut: string,
    nights: number,
  ): Promise<void> {
    try {
      for (const night of nightsOf({ from: checkIn, to: checkOut, nights })) {
        await this.database.run('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)', [
          listingId,
          night,
          bookingId,
        ]);
      }
    } catch (error) {
      if ((error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
        throw new HttpError(409, 'one of the nights has been taken');
      }
      throw error;
    }
  }

  /** Runs `work` as one transaction that holds the write lock from its start. Any refusal rolls it back. */
  private inTransaction<T>(work: () => Promise<T>): Promise<T> {
    return inWriteTransaction(this.database, work);
  }
}
