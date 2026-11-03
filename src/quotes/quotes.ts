import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { Account } from '../accounts/accounts';
import { dayOf, todayAsDay } from '../dates';
import { requireNumber, requireObject, requireString } from '../fields';
import { HttpError } from '../http';
import { CancellationPolicy, Listing, Listings } from '../listings/listings';
import { weekdayOf } from '../listings/arrival-days';
import { HouseRules, houseRulesOf } from '../listings/house-rules';
import { discountOf } from '../listings/discounts';
import { extraGuestsLineOf } from '../listings/extra-guests';
import { codeGivenTo, discountForCode } from '../listings/promotion-codes';
import { secondsFromEnvironment } from '../seconds';

export const DEFAULT_QUOTE_TTL_SECONDS = 1800;

/**
 * How long a quote is valid, from `QUOTE_TTL_SECONDS`. Unset or empty is the default. Anything else that is
 * not a whole number of seconds, 1 or more, stops the application from starting.
 */
export function quoteTtlFromEnvironment(value: string | undefined): number {
  return secondsFromEnvironment('QUOTE_TTL_SECONDS', value, DEFAULT_QUOTE_TTL_SECONDS);
}

/** Who a line of a quote is for. The platform takes nothing: its one line is always 0. */
export type QuoteLineFor = 'host' | 'external' | 'platform';

/** One named amount of a quote, in cents, for whom it is. */
export interface QuoteLine {
  label: string;
  for: QuoteLineFor;
  amount: number;
}

/** One night of a stay as its quote priced it, in cents: its date, and the price it was given at. */
export interface NightlyPrice {
  date: string;
  price: number;
}

/** A quote as the API answers it. Once given it never changes. */
export interface Quote {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  /** Each night of the stay in date order, at the price it was quoted, before any discount. Their sum is the nights line. */
  nightlyPrices: NightlyPrice[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  /** The house rules and arrival and departure times the listing had when the quote was given. */
  houseRules: HouseRules;
  validUntil: string;
  /** The promotion code whose discount the quote applied, in capitals, or `null` when none did. */
  code: string | null;
}

interface QuoteRequest {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  /** The promotion code the traveller gave, in capitals, if any. */
  code?: string;
}

/** The day, as a count of days since 1970-01-01, of a date that must be real. Anything else is `422`. */
function dayFrom(value: string, field: string): number {
  const day = dayOf(value);
  if (day === undefined) {
    throw new HttpError(422, `${field} must be a date as YYYY-MM-DD`);
  }
  return day;
}

/** The dates of a stay and its length in nights. */
export interface StayDates {
  checkIn: string;
  checkOut: string;
  nights: number;
}

/**
 * Checks the dates of a stay, as a quote and a change of dates both do. A date that is not real is `422`. The stay
 * must start today or later and be at least one night. The listing's own limits are checked by `checkStayTerms`.
 */
export function parseStayDates(checkIn: string, checkOut: string, today: number): StayDates {
  const checkInDay = dayFrom(checkIn, 'checkIn');
  const checkOutDay = dayFrom(checkOut, 'checkOut');
  if (checkInDay < today) {
    throw new HttpError(422, 'checkIn must not be before today');
  }
  const nights = checkOutDay - checkInDay;
  if (nights < 1) {
    throw new HttpError(422, 'checkOut must be after checkIn: a stay is at least one night');
  }
  return { checkIn, checkOut, nights };
}

/**
 * Checks a request for a quote. A missing or mistyped field is `400`; a value not allowed is `422`.
 * The stay must start today or later and be at least one night. The listing's own limits are checked later.
 */
export function parseQuoteRequest(body: unknown, today: number): QuoteRequest {
  const fields = requireObject(body);
  const listingId = requireString(fields, 'listingId');
  const checkIn = requireString(fields, 'checkIn');
  const checkOut = requireString(fields, 'checkOut');
  const guests = requireNumber(fields, 'guests');
  // Optional: a promotion code, if the traveller gives one. Its existence on the listing is checked when the quote is given.
  const code = codeGivenTo(fields.code);

  const stay = parseStayDates(checkIn, checkOut, today);
  if (!Number.isInteger(guests) || guests < 1) {
    throw new HttpError(422, 'guests must be a whole number, 1 or more');
  }
  return { listingId, checkIn, checkOut, guests, nights: stay.nights, ...(code === undefined ? {} : { code }) };
}

/**
 * Checks a stay against the listing's own terms of today: its guests, its length, its booking window, and its arrival
 * and departure days. Each refusal is `422`. Whether the nights are free is checked apart, since a change of dates
 * counts the nights its own booking holds as free.
 */
export function checkStayTerms(listing: Listing, stay: StayDates & { guests: number }, today: number): void {
  if (stay.guests > listing.capacity) {
    throw new HttpError(422, `the listing takes ${listing.capacity} guests at most`);
  }
  if (stay.nights < listing.minNights || stay.nights > listing.maxNights) {
    throw new HttpError(422, `the listing takes stays of ${listing.minNights} to ${listing.maxNights} nights`);
  }
  const daysAhead = dayOf(stay.checkIn)! - today;
  if (daysAhead < listing.bookingWindow.minNoticeDays) {
    throw new HttpError(422, `the listing needs ${listing.bookingWindow.minNoticeDays} days of notice before a stay`);
  }
  if (daysAhead > listing.bookingWindow.maxAdvanceDays) {
    throw new HttpError(
      422,
      `the listing takes stays starting at most ${listing.bookingWindow.maxAdvanceDays} days ahead`,
    );
  }
  if (!listing.arrivalDays.checkInDays.includes(weekdayOf(dayOf(stay.checkIn)!))) {
    throw new HttpError(422, `the listing takes stays starting on ${listing.arrivalDays.checkInDays.join(', ')}`);
  }
  if (!listing.arrivalDays.checkOutDays.includes(weekdayOf(dayOf(stay.checkOut)!))) {
    throw new HttpError(422, `the listing takes stays ending on ${listing.arrivalDays.checkOutDays.join(', ')}`);
  }
}

/**
 * The lines of a stay at the listing's terms of `today`, whether the promotion code given (if any) is the discount
 * applied, and each night's price. Each night costs its own price: a season's where one prices it, the listing's nightly
 * price elsewhere. A stay that gets a discount (see `discountOf`) has the largest one of them as a line of its own, after
 * the nights, and only the nights are discounted. A stay with guests above the listing's `fromGuests` (see
 * `extraGuestsLineOf`) has a line for them after the discount, which is not discounted. The platform's line is always 0.
 */
export async function stayPricing(
  listings: Listings,
  listing: Listing,
  stay: StayDates & { guests: number },
  today: number,
  promotion?: { code: string; percent: number },
): Promise<{ lines: QuoteLine[]; promotionApplied: boolean; nightlyPrices: NightlyPrice[] }> {
  const nightlyPrices = (
    await listings.nightlyPricesOf(listing, { from: stay.checkIn, to: stay.checkOut, nights: stay.nights })
  ).map(night => ({ date: night.date, price: night.nightlyPrice }));
  const nightsAmount = nightlyPrices.reduce((sum, night) => sum + night.price, 0);
  const discount = discountOf(
    listing.discounts,
    listing.lastMinute,
    { nights: stay.nights, daysAhead: dayOf(stay.checkIn)! - today, nightsAmount },
    promotion,
  );
  const extraGuests = extraGuestsLineOf(listing.extraGuests, stay.guests, stay.nights);
  const lines: QuoteLine[] = [
    { label: 'Nights', for: 'host', amount: nightsAmount },
    ...(discount === undefined ? [] : [{ label: discount.label, for: 'host' as const, amount: discount.amount }]),
    ...(extraGuests === undefined
      ? []
      : [{ label: extraGuests.label, for: 'host' as const, amount: extraGuests.amount }]),
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: stay.guests * stay.nights * listing.touristTax },
    { label: 'Platform share', for: 'platform', amount: 0 },
  ];
  return { lines, promotionApplied: discount?.fromPromotion === true, nightlyPrices };
}

interface QuoteRow {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines_json: string;
  nightly_prices_json: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  house_rules_json: string;
  valid_until: string;
  code: string | null;
}

function toQuote(row: QuoteRow): Quote {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(row.lines_json) as QuoteLine[],
    nightlyPrices: JSON.parse(row.nightly_prices_json) as NightlyPrice[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: houseRulesOf(row.house_rules_json),
    validUntil: row.valid_until,
    code: row.code,
  };
}

/**
 * A quote in a traveller's list: its stay and total, and whether it is still valid, which is so while its `validUntil`
 * has not passed, booked or not.
 */
export interface QuoteSummary {
  id: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  total: number;
  validUntil: string;
  valid: boolean;
}

/** The quotes the application has given. Each is kept whole, so a later change to its listing does not reach it. */
export class Quotes {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
    private readonly ttlSeconds: number,
  ) {}

  /**
   * Gives a quote to a signed-in account for a listing, a stay and a number of guests, and returns its id.
   * A stay that gets a discount (see `discountOf`) has the largest of its discounts as a line of its own.
   * A listing the account cannot see is `404`, as it is everywhere else; a host asking about their own listing
   * is `403`. Then: a stay the listing does not take, guests it does not take, a stay that starts with less notice
   * or further ahead than its booking window allows, or a stay that starts or ends on a day the listing does not allow,
   * is `422`; a stay with a night blocked, booked, or held by someone else is `409`. The traveller's own holds do not
   * take their nights. A promotion code given (see `discountForCode`) must be one of the listing's, else `422`, and have
   * a use left, else `409`; the quote keeps it only when its discount is the one applied.
   */
  async create(actor: Account, body: unknown): Promise<string> {
    const today = todayAsDay();
    const request = parseQuoteRequest(body, today);
    const listing = await this.listings.findVisible(request.listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if (listing.hostId === actor.id) {
      throw new HttpError(403, 'a host cannot ask for a quote on their own listing');
    }
    checkStayTerms(listing, request, today);
    if (
      await this.listings.hasUnavailableNight(listing.id, request.checkIn, request.checkOut, {
        exceptHolderId: actor.id,
      })
    ) {
      throw new HttpError(409, 'one of the nights cannot be booked');
    }

    // A promotion code the traveller gave must exist on the listing and have a use left; it is then one discount among the others.
    const promotion =
      request.code === undefined ? undefined : await discountForCode(this.database, listing.id, request.code);
    const { lines, promotionApplied, nightlyPrices } = await stayPricing(
      this.listings,
      listing,
      request,
      today,
      promotion,
    );
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const createdAt = Date.now();
    const validUntil = new Date(createdAt + this.ttlSeconds * 1000).toISOString();

    const id = randomUUID();
    await this.database.run(
      `INSERT INTO quotes
         (id, listing_id, viewer_id, check_in, check_out, guests, nights, lines_json, nightly_prices_json, total,
          cancellation_policy, house_rules_json, valid_until, created_at, code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        listing.id,
        actor.id,
        request.checkIn,
        request.checkOut,
        request.guests,
        request.nights,
        JSON.stringify(lines),
        JSON.stringify(nightlyPrices),
        total,
        listing.cancellationPolicy,
        JSON.stringify(listing.houseRules),
        validUntil,
        new Date(createdAt).toISOString(),
        promotionApplied && promotion !== undefined ? promotion.code : null,
      ],
    );
    return id;
  }

  /**
   * The quotes the account was given, the most recently given first. Each says whether it is still valid: it is, while its
   * `validUntil` has not passed, whether or not a booking was made on it. Only the traveller who asked sees them.
   */
  async listMine(actor: Account): Promise<QuoteSummary[]> {
    const at = Date.now();
    const rows = await this.database.all<QuoteRow>(
      'SELECT * FROM quotes WHERE viewer_id = ? ORDER BY created_at DESC, seq DESC',
      [actor.id],
    );
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      total: row.total,
      validUntil: row.valid_until,
      valid: Date.parse(row.valid_until) > at,
    }));
  }

  /** The quote as it was given. Only the traveller who asked for it may read it: anyone else is `404`. */
  async read(actor: Account, id: string): Promise<Quote> {
    const row = await this.database.get<QuoteRow>('SELECT * FROM quotes WHERE id = ? AND viewer_id = ?', [
      id,
      actor.id,
    ]);
    if (row === undefined) {
      throw new HttpError(404, 'no such quote');
    }
    return toQuote(row);
  }
}
