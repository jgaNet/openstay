import { clockNow } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { DAY_MS, daysFromToday, dayOf } from '../dates';
import { checkRange, nightsOf, NightRange } from '../listings/calendar';
import { CancellationPolicy, Listings } from '../listings/listings';
import { Currency, currencyOf } from '../listings/currencies';
import { Refusal } from '../errors';
import { HouseRules } from '../listings/house-rules';
import { Notice, Notices } from '../notices/notices';
import { NightlyPrice, priceStay, Quotes, QuoteLine } from '../quotes/quotes';
import type { CardFees } from '../quotes/card-fees';
import type { CityTouristTaxes } from '../quotes/city-tourist-tax';
import { useUpPromotionCode } from '../quotes/promotion-codes';
import { inTransaction } from '../transactions';
import { Canceller, refundableOf } from './cancellation';
import { checkCancellations } from '../flags/flags';
import { expireHolds } from '../holds/expiry';
import { useUpHolds } from '../holds/holds';
import { expireRequests } from './expiry';
import { historyOf, HistoryEntry, recordStatus } from './history';
import { Conditions, conditionsOf, recordConditions } from './conditions';
import { abandonAsked, DEFAULT_PAYMENT_TTL_SECONDS, paymentStarted } from '../payments/booking-payments';
import { BookingRefundStatus, refundStateOf } from '../payments/refunds';
import { NightCaps } from './night-cap';
import type { Terms } from '../terms/terms';

/**
 * `requested` waits for the host to accept or decline; `confirmed` is a stay the host accepted, or booked at once;
 * `declined` is a request the host refused; `expired` is a request the host did not decide in time; `cancelled` is a
 * confirmed stay cancelled by its traveller or its host; `lapsed` is a confirmed stay its traveller did not pay for by
 * its payment deadline.
 */
export const BOOKING_STATUSES = ['requested', 'confirmed', 'declined', 'expired', 'cancelled', 'lapsed'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** The longest `Idempotency-Key` a booking takes. */
export const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

/** The seconds a request waits for its host's decision until the application says otherwise: a day. */
export const DEFAULT_BOOKING_REQUEST_TTL_SECONDS = 86_400;

/** Checks how long a request waits for its host: a whole number of seconds, at least 1. Returns it. */
export function checkBookingRequestTtl(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('BOOKING_REQUEST_TTL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

/**
 * A booking as its traveller and its host read it. The nightly prices, lines, total, policy and house rules are those of the
 * quote it came from, or of the new stay once its dates changed. `expiresAt` is set only while the booking is a request waiting for its host's decision. A cancelled booking also
 * says who cancelled it, when, and what it owes back. Its `refund` says where that money is: `owed` until the refund is asked of
 * the provider, `pending` while the provider works on it, `refunded` once the provider says so (see `refundStateOf`). `contact`
 * is the other party's email, set once the booking has been confirmed (a cancelled booking was confirmed first), and absent
 * before that.
 */
export interface Booking {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The guests who are children (request 91), as its quote had them; a change of dates keeps them. */
  children: number;
  nightlyPrices: NightlyPrice[];
  lines: QuoteLine[];
  total: number;
  /** The currency of the booking's amounts: its quote's, which a change of dates keeps (request 87). */
  currency: Currency;
  cancellationPolicy: CancellationPolicy;
  houseRules: HouseRules;
  status: BookingStatus;
  expiresAt?: string;
  cancellation?: { by: Canceller; at: string; refundable: number };
  refund?: { amount: number; status: BookingRefundStatus };
  contact?: { email: string };
  /** The version of the terms its traveller had accepted when booking (request 98); `null` for a booking made while none existed. */
  termsVersion: string | null;
}

/** The answer to a booking: its id, and whether this request made it (`false` when an earlier one with the same key did). */
export interface BookingResult {
  id: string;
  created: boolean;
}

/** What a booking's transaction makes: the answer, and the notice to send to the host once it has committed. */
interface Booked extends BookingResult {
  notice?: Notice;
}

export interface Row {
  id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  children: number;
  nightly_prices: string;
  lines: string;
  total: number;
  currency: string;
  cancellation_policy: CancellationPolicy;
  house_rules: string;
  status: BookingStatus;
  expires_at: string | null;
  payment_due_at: string | null;
  cancelled_by: Canceller | null;
  cancelled_at: string | null;
  refundable: number | null;
  terms_version: string | null;
}

/** The status a booking reads as at `now`: a request whose time has passed reads as expired, whether or not it was ended yet. */
function statusAt(row: Row, now: number): BookingStatus {
  if (row.status === 'requested' && Date.parse(row.expires_at ?? '') <= now) {
    return 'expired';
  }
  return row.status;
}

/** Checks an `Idempotency-Key` header: 1 to `MAX_IDEMPOTENCY_KEY_LENGTH` characters once trimmed. Returns the key trimmed. */
export function checkIdempotencyKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new Refusal(400, `the Idempotency-Key is from 1 to ${MAX_IDEMPOTENCY_KEY_LENGTH} characters`);
  }
  return trimmed;
}

/**
 * The bookings the application keeps, in the database it was given. A booking is made from a quote of its traveller's:
 * on a listing that books at once it is confirmed; on a listing in `request` mode it is a request, which holds its
 * nights until the host accepts it (confirmed), declines it (declined), or the time for a decision passes (expired).
 * Every held night is written in the same transaction as the booking, under a primary key on the listing and the
 * night, so one night can never be held twice, whichever server asks.
 */
export class Bookings {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly quotes: Quotes,
    private readonly notices: Notices,
    private readonly requestTtlSeconds: number = DEFAULT_BOOKING_REQUEST_TTL_SECONDS,
    private readonly paymentTtlSeconds: number = DEFAULT_PAYMENT_TTL_SECONDS,
    private readonly cardFees: CardFees | undefined,
    private readonly cityTaxes: CityTouristTaxes | undefined,
    private readonly terms: Terms,
  ) {
    this.nightCaps = new NightCaps(database);
  }

  /** The cities' night caps (request 93): a booking confirmed at once, accepted, or whose dates change is checked against them. */
  private readonly nightCaps: NightCaps;

  /**
   * A booking row as its readers see it at `now`. A cancelled one says what it owes back, and where that money is: its refund
   * is read from the refunds the provider has been asked for (see `refundStateOf`).
   */
  private async toBooking(row: Row, now: number): Promise<Booking> {
    const status = await this.statusOf(row, now);
    const cancelled = status === 'cancelled' && row.cancelled_by !== null && row.cancelled_at !== null;
    const refundable = row.refundable ?? 0;
    return {
      id: row.id,
      listingId: row.listing_id,
      travellerId: row.traveller_id,
      hostId: row.host_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      children: row.children,
      nightlyPrices: JSON.parse(row.nightly_prices) as NightlyPrice[],
      lines: JSON.parse(row.lines) as QuoteLine[],
      total: row.total,
      currency: currencyOf(row.currency),
      cancellationPolicy: row.cancellation_policy,
      houseRules: JSON.parse(row.house_rules) as HouseRules,
      status,
      termsVersion: row.terms_version ?? null,
      ...(status === 'requested' ? { expiresAt: row.expires_at ?? undefined } : {}),
      ...(cancelled
        ? {
            cancellation: { by: row.cancelled_by!, at: row.cancelled_at!, refundable },
            refund: await refundStateOf(this.database, row.id, refundable),
          }
        : {}),
    };
  }

  /**
   * The status a booking reads as at `now`. A request whose time has passed reads as `expired`, read from what is stored and
   * stored by nothing here. A booking whose payment is overdue lapses at the next sweep (see `lapseUnpaid`): it reads as `lapsed`
   * once the sweep has stored it, and as `confirmed` until then.
   */
  private async statusOf(row: Row, now: number): Promise<BookingStatus> {
    return statusAt(row, now);
  }

  /**
   * Books the stay of a quote the traveller asked for. Refused when the quote is someone else's (a 404, as for any
   * quote), no longer valid, for a listing that is not published, or when one of its nights is blocked, booked or
   * requested. The booking is confirmed at once, or made a request when the listing is in `request` mode. A quote that
   * applied a promotion code takes one use of it, and is refused (409) when the code has none left.
   *
   * With an `idempotencyKey`, a traveller who sends a key they already booked with gets that booking's id back and no
   * new booking is made. The check and the booking share one transaction, so two requests with the same key cannot
   * both make a booking.
   */
  async create(travellerId: string, quoteId: string, idempotencyKey?: string): Promise<BookingResult> {
    const booked = await inTransaction<Booked>(this.database, async () => {
      const now = clockNow();
      await expireRequests(this.database, now);
      await expireHolds(this.database, now);
      if (idempotencyKey !== undefined) {
        const earlier = (await this.database
          .prepare('SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?')
          .get(travellerId, idempotencyKey)) as unknown as { id: string } | undefined;
        if (earlier) {
          return { id: earlier.id, created: false };
        }
      }
      // The traveller must have accepted the current terms (request 98), and the booking keeps the version it accepted.
      const termsVersion = await this.terms.requireAccepted(travellerId);

      const quote = await this.quotes.get(quoteId, travellerId);
      if (Date.parse(quote.validUntil) <= now) {
        throw new Refusal(409, 'the quote is no longer valid');
      }
      const listing = await this.listings.find(quote.listingId);
      if (!listing || !(await this.listings.onOffer(listing))) {
        throw new Refusal(409, 'the listing is not published');
      }
      const range = { from: quote.checkIn, to: quote.checkOut };
      // The traveller's own holds do not take their nights: a hold is for its traveller to book.
      if (await this.listings.hasUnavailableNight(listing.id, range, travellerId)) {
        throw new Refusal(409, 'one of the nights is no longer available');
      }
      // A quote that applied a promotion code takes one of its uses. With no use left the booking is refused, and so is a
      // second booking that would take the last use: the use is taken in the same transaction as the booking.
      if (quote.code !== null) {
        await useUpPromotionCode(this.database, listing.id, quote.code);
      }

      const id = randomUUID();
      const requested = listing.bookingMode === 'request';
      // A request is not refused by the cap: its host is, when it accepts it (request 93). A stay confirmed at once is checked now.
      if (!requested) {
        await this.nightCaps.checkStay(listing.id, range);
      }
      const expiresAt = requested ? new Date(now + this.requestTtlSeconds * 1000).toISOString() : null;
      const at = new Date(now).toISOString();
      await this.database
        .prepare(
          `INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, children, lines,
                                   total, cancellation_policy, house_rules, status, idempotency_key, created_at, expires_at,
                                   payment_due_at, nightly_prices, currency, terms_version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          quote.id,
          listing.id,
          travellerId,
          listing.hostId,
          quote.checkIn,
          quote.checkOut,
          quote.guests,
          quote.children,
          JSON.stringify(quote.lines),
          quote.total,
          quote.cancellationPolicy,
          // The house rules of the quote, not of the listing: the booking keeps what its traveller accepted.
          JSON.stringify(quote.houseRules),
          requested ? 'requested' : 'confirmed',
          idempotencyKey ?? null,
          at,
          expiresAt,
          // A booking confirmed at once is due its payment a TTL after now; a request is due one when its host accepts it.
          requested ? null : new Date(now + this.paymentTtlSeconds * 1000).toISOString(),
          JSON.stringify(quote.nightlyPrices),
          quote.currency,
          termsVersion,
        );
      const holdNight = this.database.prepare(
        'INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)',
      );
      for (const night of nightsOf(range)) {
        await holdNight.run(listing.id, night, id);
      }
      // The stay is booked, so the traveller's holds that share its nights are used up.
      await useUpHolds(this.database, travellerId, listing.id, range);
      // The booking's own conditions: the quote's, made by the traveller who booked, from the time it was made.
      await recordConditions(this.database, id, {
        since: at,
        by: travellerId,
        checkIn: quote.checkIn,
        checkOut: quote.checkOut,
        guests: quote.guests,
        lines: quote.lines,
        total: quote.total,
        currency: quote.currency,
        cancellationPolicy: quote.cancellationPolicy,
        houseRules: quote.houseRules,
      });
      // A request is made by its traveller; a booking confirmed at once is made by nobody.
      await recordStatus(this.database, id, requested ? 'requested' : 'confirmed', requested ? travellerId : null, at);
      // The host hears of the booking in the same transaction, so a booking recorded has its notice, and none otherwise.
      const notice = await this.notices.record(
        id,
        listing.hostId,
        requested ? 'booking-requested' : 'booking-confirmed',
        at,
      );
      return { id, created: true, notice };
    });
    // Sent only now that the booking is committed: a notice for a booking that was rolled back would tell the host of nothing.
    if (booked.notice) {
      await this.notices.deliver(booked.notice);
    }
    return { id: booked.id, created: booked.created };
  }

  /**
   * The host accepts a request waiting for a decision: the booking becomes confirmed and keeps its nights. Only the
   * host of the listing decides. Refused (409) when the request has expired or is no longer waiting.
   */
  async accept(id: string, hostId: string): Promise<Booking> {
    return this.decide(id, hostId, 'confirmed');
  }

  /**
   * The host declines a request waiting for a decision: the booking becomes declined and its nights are free again.
   * Only the host of the listing decides. Refused (409) when the request has expired or is no longer waiting.
   */
  async decline(id: string, hostId: string): Promise<Booking> {
    return this.decide(id, hostId, 'declined');
  }

  /**
   * Cancels a confirmed booking. Only its traveller or its host may cancel it (anyone else gets a 404). A booking that
   * is not confirmed, or is already cancelled, is refused (409), and so is a stay whose check-in date has passed.
   * What is owed back is worked out now, by who cancels and, for a traveller, by the policy the booking was made under
   * and the days to the check-in. The booking's nights are free again. Nothing is refunded here: the refund is asked of the
   * provider in the background (see `Refunds`), and reads `owed` until it is.
   */
  async cancel(id: string, viewerId: string): Promise<Booking> {
    await inTransaction(this.database, async () => {
      const now = clockNow();
      const row = await this.visible(id, viewerId);
      if (row.traveller_id !== viewerId && !(await this.decides(row, viewerId))) {
        throw new Refusal(403, 'only the traveller or the host of a listing cancels a booking');
      }
      if (row.status === 'cancelled') {
        throw new Refusal(409, 'the booking is already cancelled');
      }
      if (statusAt(row, now) !== 'confirmed') {
        throw new Refusal(409, 'only a confirmed booking can be cancelled');
      }
      const today = Math.floor(now / DAY_MS) * DAY_MS;
      const days = ((dayOf(row.check_in) ?? NaN) - today) / DAY_MS;
      if (days < 0) {
        throw new Refusal(409, 'the check-in date has passed');
      }
      const by: Canceller = row.traveller_id === viewerId ? 'traveller' : 'host';
      const refundable = refundableOf(
        { lines: JSON.parse(row.lines) as QuoteLine[], cancellationPolicy: row.cancellation_policy },
        by,
        days,
      );
      const at = new Date(now).toISOString();
      await this.database
        .prepare(
          "UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?",
        )
        .run(by, at, refundable, id);
      await this.database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
      await recordStatus(this.database, id, 'cancelled', viewerId, at);
      if (by === 'traveller') {
        await checkCancellations(this.database, row.traveller_id, at);
      }
    });
    return this.get(id, viewerId);
  }

  /**
   * Changes the dates of a confirmed booking to a new stay with the same guests. Only its traveller may: anyone else who
   * may see the booking gets a 403, and anyone else a 404. A booking that is not confirmed is refused (409), and so is a
   * new stay a quote for those dates would refuse (see `priceStay`), or one on a listing that is not published.
   *
   * The nights the booking holds are its own: they are free while the new stay is checked, so a new stay may keep some
   * of them, and the nights it does not keep are free afterwards. The new stay is priced at the listing's terms of now,
   * and its lines and total replace the booking's. The cancellation policy and the house rules stay the booking's own.
   * The change is a `changed` step of the history, by its traveller. No notice is sent: the host is not told again.
   * A refused change changes nothing. Answers the booking as it now stands.
   */
  async changeDates(id: string, travellerId: string, stay: { checkIn: string; checkOut: string }): Promise<Booking> {
    await inTransaction(this.database, async () => {
      const now = clockNow();
      await expireRequests(this.database, now);
      await expireHolds(this.database, now);
      const row = await this.visible(id, travellerId);
      if (row.traveller_id !== travellerId) {
        throw new Refusal(403, 'only the traveller of a booking changes its dates');
      }
      if (statusAt(row, now) !== 'confirmed') {
        throw new Refusal(409, 'only a confirmed booking can change its dates');
      }
      if (await paymentStarted(this.database, id)) {
        throw new Refusal(409, 'a booking whose payment is under way, paid or declared paid cannot change its dates');
      }
      await abandonAsked(this.database, id);
      const range = checkRange({ from: stay.checkIn, to: stay.checkOut }, 422);
      const listing = await this.listings.find(row.listing_id);
      if (!listing || !(await this.listings.onOffer(listing))) {
        throw new Refusal(409, 'the listing is not published');
      }
      // The booking's own nights are free while the new stay is checked. A refusal rolls this back with the rest.
      await this.database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
      // The new stay is priced as a quote would be today, with the booking's children (request 91).
      const priced = await priceStay(this.listings, listing, range, row.guests, travellerId, undefined, this.cardFees, {
        children: row.children,
        cityTaxes: this.cityTaxes,
      });
      await this.database
        .prepare(
          'UPDATE bookings SET check_in = ?, check_out = ?, nightly_prices = ?, lines = ?, total = ? WHERE id = ?',
        )
        .run(
          range.from,
          range.to,
          JSON.stringify(priced.nightlyPrices),
          JSON.stringify(priced.lines),
          priced.total,
          id,
        );
      // The new stay must keep its city's cap, the booking's own old nights left out (request 93). A refusal rolls this back.
      await this.nightCaps.checkStay(listing.id, range, id);
      const holdNight = this.database.prepare(
        'INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)',
      );
      for (const night of nightsOf(range)) {
        await holdNight.run(listing.id, night, id);
      }
      // The new stay takes the nights of the traveller's holds it shares, which are used up as a booking's are.
      await useUpHolds(this.database, travellerId, listing.id, range);
      const at = new Date(now).toISOString();
      // A new version of the conditions: the new stay, its lines and total, with the policy and house rules the booking keeps.
      await recordConditions(this.database, id, {
        since: at,
        by: travellerId,
        checkIn: range.from,
        checkOut: range.to,
        guests: row.guests,
        lines: priced.lines,
        total: priced.total,
        currency: currencyOf(row.currency),
        cancellationPolicy: row.cancellation_policy,
        houseRules: JSON.parse(row.house_rules) as HouseRules,
      });
      await recordStatus(this.database, id, 'changed', travellerId, at);
    });
    return this.get(id, travellerId);
  }

  /**
   * The booking, when `viewerId` may see it: its traveller, or anyone who may read its listing as its host or a member of
   * its organisation. Anyone else, or an unknown id, gets a 404.
   */
  async get(id: string, viewerId: string): Promise<Booking> {
    const row = await this.visible(id, viewerId);
    return this.withContact(row, viewerId, await this.toBooking(row, clockNow()));
  }

  /** The booking row, when `viewerId` may see it (see `get`). Anyone else, or an unknown id, gets a 404. */
  async visible(id: string, viewerId: string): Promise<Row> {
    const row = (await this.database.prepare('SELECT * FROM bookings WHERE id = ?').get(id)) as unknown as
      Row | undefined;
    if (
      !row ||
      (row.traveller_id !== viewerId && (await this.listings.standingOn(row.listing_id, viewerId)) === undefined)
    ) {
      throw new Refusal(404, 'there is no such booking');
    }
    return row;
  }

  /**
   * Whether `viewerId` decides the requests of a booking, and cancels it as its host: the host of its listing or a manager
   * of the listing's organisation. A traveller decides nothing of its own booking, even when it manages the listing.
   */
  async decides(row: Row, viewerId: string): Promise<boolean> {
    if (row.traveller_id === viewerId) {
      return false;
    }
    const standing = await this.listings.standingOn(row.listing_id, viewerId);
    return standing === 'host' || standing === 'manager';
  }

  /**
   * The requested and confirmed bookings of a host's listings, of any state of the listing, whose stay shares a night
   * with a checked range of nights. Ordered by check-in date, then listing id, then booking id. Each reads as `get`
   * gives it to its host. A request whose time has passed reads as expired, so it is not among them.
   */
  async hostedBetween(hostId: string, range: NightRange): Promise<Booking[]> {
    const now = clockNow();
    const at = new Date(now).toISOString();
    const rows = (await this.database
      .prepare(
        `SELECT * FROM bookings
            WHERE host_id = ? AND status IN ('requested', 'confirmed') AND check_in < ? AND check_out > ?
              AND NOT (status = 'requested' AND expires_at <= ?)
            ORDER BY check_in ASC, listing_id ASC, id ASC`,
      )
      .all(hostId, range.to, range.from, at)) as unknown as Row[];
    return Promise.all(rows.map(async row => this.withContact(row, hostId, await this.toBooking(row, now))));
  }

  /**
   * Whether the stay of a booking row took place at `now`: it reads as confirmed (neither cancelled, lapsed, nor a request still
   * waiting, declined or expired), and its check-out date is before today. Read from what is stored, like `get`.
   */
  async tookPlace(row: Row, now: number): Promise<boolean> {
    if ((await this.statusOf(row, now)) !== 'confirmed') {
      return false;
    }
    return daysFromToday(dayOf(row.check_out) ?? NaN, now) < 0;
  }

  /**
   * Adds the other party's email to a booking as `viewerId` reads it. Only a confirmed booking, or one cancelled after it
   * was confirmed, shows that email, and only while that account is open: a closed account is never a contact.
   */
  private async withContact(row: Row, viewerId: string, booking: Booking): Promise<Booking> {
    if (booking.status !== 'confirmed' && booking.status !== 'cancelled' && booking.status !== 'lapsed') {
      return booking;
    }
    const otherId = viewerId === row.traveller_id ? row.host_id : row.traveller_id;
    const other = (await this.database
      .prepare('SELECT email FROM accounts WHERE id = ? AND closed_at IS NULL')
      .get(otherId)) as { email: string } | undefined;
    return other ? { ...booking, contact: { email: other.email } } : booking;
  }

  /**
   * The history of a booking: every change of its state, the oldest first, each with the account that made it (`null`
   * when nobody did) and when. Only its traveller and its host read it; anyone else, or an unknown id, gets a 404. A
   * request whose time has passed reads as expired, and its expiry is the last entry, whether or not the run has stored it yet.
   */
  async history(id: string, viewerId: string): Promise<HistoryEntry[]> {
    const row = await this.visible(id, viewerId);
    const now = clockNow();
    const entries = await historyOf(this.database, id);
    const status = await this.statusOf(row, now);
    if (status !== row.status) {
      // The state the run has not stored yet: it reads as the last change, at the time it happened.
      entries.push({ status, by: null, at: row.expires_at as string });
    }
    return entries;
  }

  /**
   * The conditions of a booking, every version the oldest first, for `viewerId` when it may see the booking (see `get`):
   * its traveller, its host, or a member of its organisation. Anyone else, or an unknown id, gets a 404.
   */
  async conditions(id: string, viewerId: string): Promise<Conditions[]> {
    await this.visible(id, viewerId);
    return conditionsOf(this.database, id);
  }

  /** The traveller's own bookings, the most recently made first. */
  async mine(travellerId: string): Promise<Booking[]> {
    const now = clockNow();
    const rows = (await this.database
      .prepare('SELECT * FROM bookings WHERE traveller_id = ? ORDER BY created_at DESC, seq DESC')
      .all(travellerId)) as unknown as Row[];
    return Promise.all(rows.map(row => this.toBooking(row, now)));
  }

  /** The bookings of a listing, the most recently made first. The caller checks the host owns the listing. */
  async ofListing(listingId: string): Promise<Booking[]> {
    const now = clockNow();
    const rows = (await this.database
      .prepare('SELECT * FROM bookings WHERE listing_id = ? ORDER BY created_at DESC, seq DESC')
      .all(listingId)) as unknown as Row[];
    return Promise.all(rows.map(row => this.toBooking(row, now)));
  }

  /**
   * Gives a request its host's decision. Refused for anyone who may not see the booking (404), for a viewer who is its
   * traveller rather than its host (403), and for a booking that is not waiting: one already decided, or expired.
   * Declining frees the nights the request held.
   */
  private async decide(id: string, hostId: string, outcome: 'confirmed' | 'declined'): Promise<Booking> {
    await inTransaction(this.database, async () => {
      const now = clockNow();
      await expireRequests(this.database, now);
      const row = await this.visible(id, hostId);
      if (!(await this.decides(row, hostId))) {
        throw new Refusal(403, 'only the host of a listing decides its requests');
      }
      const status = statusAt(row, now);
      if (status === 'expired') {
        throw new Refusal(409, 'the request has expired');
      }
      if (status !== 'requested') {
        throw new Refusal(409, 'the booking is not waiting for a decision');
      }
      // A suspended host's requests are left to expire: nobody accepts them.
      if (outcome === 'confirmed' && (await this.listings.hostSuspended(row.host_id))) {
        throw new Refusal(409, 'the listing is not published');
      }
      // Accepting confirms the stay, so it must keep its city's cap (request 93). A declined request takes no nights.
      if (outcome === 'confirmed') {
        await this.nightCaps.checkStay(row.listing_id, { from: row.check_in, to: row.check_out }, id);
      }
      // Accepted now: its payment is due a TTL after this time. A declined request was never confirmed, so is due nothing.
      await this.database
        .prepare('UPDATE bookings SET status = ?, expires_at = NULL, payment_due_at = ? WHERE id = ?')
        .run(outcome, outcome === 'confirmed' ? new Date(now + this.paymentTtlSeconds * 1000).toISOString() : null, id);
      await recordStatus(this.database, id, outcome, hostId, new Date(now).toISOString());
      if (outcome === 'declined') {
        await this.database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(id);
      }
    });
    return this.get(id, hostId);
  }
}
