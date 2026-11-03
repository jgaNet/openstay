import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { BookingWindowTerms, noticeDays } from '@Contexts/Booking/Domain/Quote/BookingWindow';
import { ArrivalDaysTerms, checkInAllowed, checkOutAllowed } from '@Contexts/Booking/Domain/Quote/ArrivalDays';
import { StayQuotedEvent } from '@Contexts/Booking/Domain/Quote/Events/QuoteEvents';
import {
  CheckInDayNotAllowed,
  CheckInInPast,
  CheckOutDayNotAllowed,
  HostOfListing,
  AdvanceTooLong,
  InvalidGuests,
  ListingNotPublished,
  NightsNotBookable,
  NoticeTooShort,
  NotATraveller,
  PromotionCodeNotUsable,
  StayTooLong,
  StayTooShort,
  TooManyGuests,
} from '@Contexts/Booking/Domain/Quote/QuoteExceptions';

/** Who pays a line: the host, the city's tax (external to the platform), or the platform itself. */
export type QuoteLineFor = 'host' | 'external' | 'platform';

/** One named euro amount of a quote, in cents, and whom it is for. */
export interface QuoteLine {
  label: string;
  for: QuoteLineFor;
  amount: number;
}

/**
 * The house rules a listing gave when a quote was given, and a booking keeps: whether pets, smoking and events are allowed,
 * and the times guests arrive from and leave before, each `HH:MM` (ADR 15).
 */
export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** The house rules a listing has until its host declares them: nothing allowed, arrival from 15:00, departure before 11:00. */
export const DEFAULT_HOUSE_RULES: HouseRules = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

/** The price of one night of a quote, in cents, before any discount: its season's, or the listing's nightly price (feature 44). */
export interface QuotedNight {
  date: string;
  price: number;
}

/** What the database holds of a quote: written once, never changed. */
export interface QuoteSnapshot {
  id: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  /** The price of each night of the stay, in date order, before any discount; they add up to the nights line (feature 44). A quote stored before it was kept has none. */
  nightlyPrices: QuotedNight[];
  cancellationPolicy: string;
  houseRules: HouseRules;
  createdAt: string;
  validUntil: string;
  /** The promotion code the quote applied, in capitals, or null when its discount is not the code's (feature 43). A quote stored before codes has none. */
  code?: string | null;
}

/** The price of one night, in cents: its season's, or the listing's nightly price (ADR 19). */
export interface NightPrice {
  date: string;
  nightlyPrice: number;
}

/** The discounts a listing gives on longer stays, in whole percentages: the weekly and the monthly one (ADR 20). */
export interface StayDiscounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** A stay of at least this many nights gets the weekly discount (ADR 20). */
export const WEEKLY_DISCOUNT_FROM_NIGHTS = 7;

/** A stay of at least this many nights gets the monthly discount instead of the weekly one (ADR 20). */
export const MONTHLY_DISCOUNT_FROM_NIGHTS = 28;

export const WEEKLY_DISCOUNT_LABEL = 'Weekly discount';
export const MONTHLY_DISCOUNT_LABEL = 'Monthly discount';
export const LAST_MINUTE_DISCOUNT_LABEL = 'Last-minute discount';
export const PROMOTION_CODE_LABEL = 'Promotion code discount';

/** A promotion code a listing has, as a quote reads it: its text in capitals, the percentage it gives and the uses left (feature 43). */
export interface PromotionCodeTerms {
  code: string;
  percent: number;
  /** A quote given with a code that has no use left is refused. */
  usesLeft: number;
}

/** The terms of a listing a quote freezes: its prices, its tax, its policy, and what it takes. */
export interface QuotedTerms {
  id: string;
  hostId: string;
  status: string;
  capacity: number;
  nightlyPrice: number;
  /** The price of the nights where it is not the nightly price, or of every night: a night with no price here costs the nightly price. */
  nightPrices?: NightPrice[];
  cleaningFee: number;
  cancellationPolicy: string;
  touristTax: number;
  minNights: number;
  maxNights: number;
  houseRules: HouseRules;
  /** The weekly and the monthly discount of the listing: a quote takes off the nights of a longer stay (ADR 20). */
  discounts: StayDiscounts;
  /** How soon and how far ahead a stay may start: a quote refuses a stay outside it (ADR 21). */
  bookingWindow: BookingWindowTerms;
  /** The days of the week a stay may start on and end on: a quote refuses a stay on any other day (ADR 22). */
  arrivalDays: ArrivalDaysTerms;
}

/** The fee a listing asks for each guest above the ones its price includes, as a quote reads it. */
export interface ExtraGuestFeeTerms {
  fromGuests: number;
  perGuestPerNight: number;
}

/** The last-minute discount a listing gives, as a quote reads it: a percentage for the stays that start within some days of today. */
export interface LastMinuteTerms {
  /** A stay whose check-in is at most this many days from today takes the discount. */
  withinDays: number;
  /** The percentage taken off the nights of such a stay. */
  percent: number;
}

export const EXTRA_GUESTS_LABEL = 'Extra guests';

/**
 * The fee for the guests above the ones the price includes, as a line of its own for the host: the extra guests, times the
 * nights, times the fee. No line for a stay with no extra guest, for a fee of 0 or for a listing with no fee. Discounts do not
 * apply to it: they are taken off the nights only.
 */
function extraGuestLines(guests: number, nights: number, fee: ExtraGuestFeeTerms | null | undefined): QuoteLine[] {
  if (!fee || fee.perGuestPerNight === 0 || guests <= fee.fromGuests) return [];
  return [
    { label: EXTRA_GUESTS_LABEL, for: 'host', amount: (guests - fee.fromGuests) * nights * fee.perGuestPerNight },
  ];
}

/** The request for a quote, as the handler has gathered its facts: the caller, the listing, the stay and what Accounts and the calendar said. */
export interface QuoteRequest {
  travellerId: string;
  isTraveller: boolean;
  listing: QuotedTerms;
  range: NightRange;
  guests: number;
  nightsFree: boolean;
  /** The fee per extra guest Pricing gave, or none until the host sets one. */
  extraGuests?: ExtraGuestFeeTerms | null;
  /** The last-minute discount Pricing gave, or none until the host sets one. */
  lastMinute?: LastMinuteTerms | null;
  /** The promotion code the traveller gave, as they gave it, or null when none was given. */
  code?: string | null;
  /** The code's terms on the listing: null when no code of that text, when the text is not a code, or none was given. */
  promotionCode?: PromotionCodeTerms | null;
}

/**
 * Whether a quote is still valid at `at`: it is not past its `validUntil`, booked or not (ADR 29). The one rule the booking
 * refuses a quote by and the read side shows a quote's validity from.
 */
export function quoteValidAt(quote: { validUntil: string }, at: string): boolean {
  return Date.parse(at) < Date.parse(quote.validUntil);
}

/** The platform's line is always named, and is always zero: OpenStay takes no commission. */
export const PLATFORM_LINE_LABEL = 'Platform share';

/**
 * The one discount a stay takes off its nights, as a line of its own for the host, or no line. Each discount that applies to the
 * stay is a candidate: the monthly one from 28 nights, the weekly one from 7 nights, and the last-minute one when the check-in is at
 * most its days from today (`notice`), and the promotion code's when the traveller gave one that has a use left. A discount of 0
 * percent is no candidate. The largest percentage wins; on a tie the earlier candidate does (monthly, then weekly, then last-minute,
 * then the code), so a stay whose discounts are equal shows the line it always showed.
 * It applies to the nights only, and its amount is rounded down to the cent before it is made negative: 10 % of 70 007 cents is
 * −7 000 (ADR 20, feature 42).
 */
function discountLines(
  nights: number,
  notice: number,
  nightsAmount: number,
  discounts: StayDiscounts,
  lastMinute: LastMinuteTerms | null | undefined,
  promotionCode: PromotionCodeTerms | null | undefined,
): QuoteLine[] {
  const candidates: { label: string; percent: number }[] = [];
  if (nights >= MONTHLY_DISCOUNT_FROM_NIGHTS) {
    candidates.push({ label: MONTHLY_DISCOUNT_LABEL, percent: discounts.monthlyPercent });
  }
  if (nights >= WEEKLY_DISCOUNT_FROM_NIGHTS) {
    candidates.push({ label: WEEKLY_DISCOUNT_LABEL, percent: discounts.weeklyPercent });
  }
  if (lastMinute && notice <= lastMinute.withinDays) {
    candidates.push({ label: LAST_MINUTE_DISCOUNT_LABEL, percent: lastMinute.percent });
  }
  if (promotionCode && promotionCode.usesLeft >= 1) {
    candidates.push({ label: PROMOTION_CODE_LABEL, percent: promotionCode.percent });
  }

  let largest: { label: string; percent: number } | undefined;
  for (const candidate of candidates) {
    if (candidate.percent > 0 && (!largest || candidate.percent > largest.percent)) largest = candidate;
  }
  if (!largest) return [];
  return [{ label: largest.label, for: 'host', amount: -Math.floor((nightsAmount * largest.percent) / 100) }];
}

/**
 * What a stay would cost, line by line, given to one traveller and frozen when it is given: a quote never changes, so a
 * host who changes a price, a fee, the tax or the policy afterwards leaves it as it was. Its lines are the nights at the
 * nightly price and the cleaning fee for the host, the city's tax for the guests and nights as an external fee, and the
 * platform's share, zero. A quote is valid for `ttlSeconds` from the moment it is given.
 *
 * The aggregate decides every refusal of a quote from the facts it is given; the handler gathers them. A refused quote is
 * a failed Result, and nothing is recorded but StayQuoted, for a quote that was given.
 */
export class Quote extends AggregateRoot {
  readonly travellerId: string;
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly nights: number;
  readonly lines: QuoteLine[];
  readonly total: number;
  readonly nightlyPrices: QuotedNight[];
  readonly cancellationPolicy: string;
  readonly houseRules: HouseRules;
  readonly createdAt: string;
  readonly validUntil: string;
  readonly code: string | null;

  private constructor(state: Omit<QuoteSnapshot, 'id'> & { id: Id; version: number }) {
    super(state.id, state.version);
    this.travellerId = state.travellerId;
    this.listingId = state.listingId;
    this.checkIn = state.checkIn;
    this.checkOut = state.checkOut;
    this.guests = state.guests;
    this.nights = state.nights;
    this.lines = state.lines;
    this.total = state.total;
    this.nightlyPrices = state.nightlyPrices;
    this.cancellationPolicy = state.cancellationPolicy;
    this.houseRules = state.houseRules;
    this.createdAt = state.createdAt;
    this.validUntil = state.validUntil;
    this.code = state.code ?? null;
  }

  /**
   * The rules a quote is refused by, the first one the stay breaks, decided from the facts the handler gathered. A hold of nights
   * is refused by the same rules (ADR 24), so they are kept in one place.
   */
  static refusalOf(request: QuoteRequest, at: string): IResult<unknown> {
    const { travellerId, isTraveller, listing, range, guests, nightsFree } = request;

    if (!isTraveller) return Result.fail(new NotATraveller());
    if (listing.hostId === travellerId) return Result.fail(new HostOfListing());
    if (listing.status !== 'published') return Result.fail(new ListingNotPublished());
    if (!Number.isSafeInteger(guests) || guests < 1) return Result.fail(new InvalidGuests());
    if (guests > listing.capacity) return Result.fail(new TooManyGuests());

    const { from, to } = range.details;
    if (from < at.slice(0, 10)) return Result.fail(new CheckInInPast());
    // The days from today to the check-in are counted in UTC, and the window is the listing's own (ADR 21).
    const notice = noticeDays(from, at);
    if (notice < listing.bookingWindow.minNoticeDays) return Result.fail(new NoticeTooShort());
    if (notice > listing.bookingWindow.maxAdvanceDays) return Result.fail(new AdvanceTooLong());
    // The weekday of each date is its weekday in UTC, and the listing's days decide it (ADR 22).
    if (!checkInAllowed(listing.arrivalDays, from)) return Result.fail(new CheckInDayNotAllowed());
    if (!checkOutAllowed(listing.arrivalDays, to)) return Result.fail(new CheckOutDayNotAllowed());

    const nights = range.nights().length;
    if (nights < listing.minNights) return Result.fail(new StayTooShort());
    if (nights > listing.maxNights) return Result.fail(new StayTooLong());
    if (!nightsFree) return Result.fail(new NightsNotBookable());
    // A code the traveller gave must be known on the listing and have a use left; a quote never takes an unknown code's discount (feature 43).
    if (request.code !== undefined && request.code !== null) {
      if (!request.promotionCode || request.promotionCode.usesLeft < 1)
        return Result.fail(new PromotionCodeNotUsable());
    }
    return Result.ok();
  }

  /**
   * Gives a quote, or refuses it with the first rule the stay breaks. The time is a parameter with a default, so the same
   * facts at the same moment give the same quote. A check-in is refused when it is before the day of `at`.
   */
  static create({
    request,
    ttlSeconds,
    at = new Date().toISOString(),
  }: {
    request: QuoteRequest;
    ttlSeconds: number;
    at?: string;
  }): IResult<Quote> {
    const refused = Quote.refusalOf(request, at);
    if (refused.isFailure()) return refused;

    const { travellerId, listing, range, guests } = request;
    const { from, to } = range.details;
    const nights = range.nights().length;

    // Each night costs its own price, and the nights line is their sum (ADR 19). The prices are kept on the quote, night by night (feature 44).
    const own = new Map((listing.nightPrices ?? []).map(night => [night.date, night.nightlyPrice]));
    const nightlyPrices: QuotedNight[] = range
      .nights()
      .map(date => ({ date, price: own.get(date) ?? listing.nightlyPrice }));
    const nightsAmount = nightlyPrices.reduce((sum, night) => sum + night.price, 0);

    const lines: QuoteLine[] = [
      { label: 'Nights', for: 'host', amount: nightsAmount },
      ...discountLines(
        nights,
        noticeDays(from, at),
        nightsAmount,
        listing.discounts,
        request.lastMinute,
        request.promotionCode,
      ),
      ...extraGuestLines(guests, nights, request.extraGuests),
      { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
      { label: 'Tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
      { label: PLATFORM_LINE_LABEL, for: 'platform', amount: 0 },
    ];
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    // The code is kept only when its discount is the one the quote applied: a larger discount takes its place, and the code is then none.
    const codeApplied = lines.some(line => line.label === PROMOTION_CODE_LABEL);

    const quote = new Quote({
      id: Id.generate(),
      version: 0,
      travellerId,
      listingId: listing.id,
      checkIn: from,
      checkOut: to,
      guests,
      nights,
      lines,
      total,
      nightlyPrices,
      cancellationPolicy: listing.cancellationPolicy,
      houseRules: { ...listing.houseRules },
      createdAt: at,
      validUntil: new Date(Date.parse(at) + ttlSeconds * 1000).toISOString(),
      code: codeApplied && request.promotionCode ? request.promotionCode.code : null,
    });
    quote.record(StayQuotedEvent.set({ quoteId: quote._id.value, listingId: listing.id, travellerId }));
    return Result.ok(quote);
  }

  /** Rebuilds a quote from storage: records nothing, and is never changed afterwards. */
  static fromSnapshot(snapshot: QuoteSnapshot): Quote {
    return new Quote({ ...snapshot, id: new Id(snapshot.id), version: 0 });
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this._id.value,
      travellerId: this.travellerId,
      listingId: this.listingId,
      checkIn: this.checkIn,
      checkOut: this.checkOut,
      guests: this.guests,
      nights: this.nights,
      lines: this.lines.map(line => ({ ...line })),
      total: this.total,
      nightlyPrices: this.nightlyPrices.map(night => ({ ...night })),
      cancellationPolicy: this.cancellationPolicy,
      houseRules: { ...this.houseRules },
      createdAt: this.createdAt,
      validUntil: this.validUntil,
      code: this.code,
    };
  }
}
