import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import {
  CheckInDayNotAllowed,
  CheckInInPast,
  CheckOutDayNotAllowed,
  GuestsInvalid,
  GuestsOverCapacity,
  NightUnavailable,
  QuoteListingNotPublished,
  StayLengthOutOfLimits,
  StayOutsideBookingWindow,
} from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { StayQuotedEvent } from '@Contexts/Booking/Domain/Quote/Events/QuoteEvents';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';
import { BookingWindowTerms, noticeOf, withinBookingWindow } from '@Contexts/Booking/Domain/BookingWindow';
import { ArrivalDaysTerms, checkInAllowed, checkOutAllowed, weekdayOf } from '@Contexts/Booking/Domain/ArrivalDays';

/** Whom a line of the quote is for: the host, the city (external) or the platform. */
export type QuotedFor = 'host' | 'external' | 'platform';

/** One named amount of a quote, in cents. */
export interface QuoteLine {
  label: string;
  for: QuotedFor;
  amount: number;
}

/** The price of one night of a stay, in cents, as the listing's terms give it. */
export interface NightPrice {
  night: string;
  nightlyPrice: number;
}

/** The discounts of a listing, each a whole percentage of the nights: for a weekly stay and for a monthly one. */
export interface StayDiscounts {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** A stay of this many nights or more takes the weekly discount. */
export const WEEKLY_STAY_NIGHTS = 7;

/** A stay of this many nights or more takes the monthly discount instead of the weekly one. */
export const MONTHLY_STAY_NIGHTS = 28;

/** The terms of the listing a quote reads: plain values, as Booking's port gives them. */
export interface QuoteTerms {
  published: boolean;
  capacity: number;
  /** The price of each night of the stay, in date order: the listing's, or the season's that covers the night. */
  nightlyPrices: NightPrice[];
  cleaningFee: number;
  touristTax: number;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  houseRules: HouseRules;
  /** The discounts of the listing as it states them now: the stay takes the one that applies to its length. */
  discounts: StayDiscounts;
  /** How soon a stay may start and how far ahead, as the listing states it now. */
  bookingWindow: BookingWindowTerms;
  /** The weekdays a stay may start on and end on, as the listing states them now. */
  arrivalDays: ArrivalDaysTerms;
  /**
   * The lines the listing adds for this stay beyond its nights, as Pricing states them (the extra guests); none when no line
   * applies. They are never discounted (docs/adr/0043-the-extra-guest-fee.md).
   */
  extraLines?: QuoteLine[];
}

/** What a quote is asked with. `at` is the moment it is given; `blockedNights` are the nights of the stay not free. */
export interface QuoteRequest extends StayRequest {
  travellerId: string;
  ttlSeconds: number;
}

/** A quote as it is stored: plain values, and the moment it stops being valid. */
export interface QuoteSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  createdAt: string;
  validUntil: string;
}

/**
 * What a stay would cost, line by line, frozen when it is given and valid for a while. It is not a booking: a quote
 * never booked is not a booking that never happened. It is never changed, so the terms it read stay as they were.
 */
export class Quote extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: string;
  readonly #stay: NightRange;
  readonly #guests: number;
  readonly #lines: QuoteLine[];
  readonly #cancellationPolicy: string;
  readonly #houseRules: HouseRules;
  readonly #createdAt: Date;
  readonly #validUntil: Date;

  private constructor(fields: {
    id: Id;
    listingId: string;
    travellerId: string;
    stay: NightRange;
    guests: number;
    lines: QuoteLine[];
    cancellationPolicy: string;
    houseRules: HouseRules;
    createdAt: Date;
    validUntil: Date;
  }) {
    super(fields.id, 0);
    this.#listingId = fields.listingId;
    this.#travellerId = fields.travellerId;
    this.#stay = fields.stay;
    this.#guests = fields.guests;
    this.#lines = fields.lines;
    this.#cancellationPolicy = fields.cancellationPolicy;
    this.#houseRules = fields.houseRules;
    this.#createdAt = fields.createdAt;
    this.#validUntil = fields.validUntil;
  }

  /**
   * Gives a quote, if the stay can be given (`priceStay` says which stays can be given and what they cost). Its Id is
   * generated here, and its creation is recorded. Its validity runs from `at` for `ttlSeconds`.
   */
  static create({ at = new Date(), ...request }: QuoteRequest): IResult<Quote> {
    const { listingId, travellerId, stay, guests, terms, blockedNights, ttlSeconds } = request;
    const lines = priceStay({ listingId, stay, guests, terms, blockedNights, at });
    if (lines.isFailure()) return lines;

    const quote = new Quote({
      id: Id.generate(),
      listingId,
      travellerId,
      stay,
      guests,
      lines: lines.data,
      cancellationPolicy: terms.cancellationPolicy,
      houseRules: { ...terms.houseRules },
      createdAt: at,
      validUntil: new Date(at.getTime() + ttlSeconds * 1000),
    });
    quote.record(StayQuotedEvent.set({ quoteId: quote.id.value, listingId, travellerId }));
    return Result.ok(quote);
  }

  get id(): Id {
    return this._id;
  }

  get listingId(): string {
    return this.#listingId;
  }

  get travellerId(): string {
    return this.#travellerId;
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this.id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId,
      checkIn: this.#stay.from,
      checkOut: this.#stay.to,
      guests: this.#guests,
      nights: this.#stay.nights.length,
      lines: this.#lines.map(line => ({ ...line })),
      total: this.#lines.reduce((sum, line) => sum + line.amount, 0),
      cancellationPolicy: this.#cancellationPolicy,
      houseRules: { ...this.#houseRules },
      createdAt: this.#createdAt.toISOString(),
      validUntil: this.#validUntil.toISOString(),
    };
  }
}

/**
 * Whether a quote that stops being valid at `validUntil` is still valid at `at`: it is valid until that moment, and not
 * from it on. A quote's validity is judged here whether it is booked or read (docs/adr/0026-the-conditions-as-they-were-accepted.md).
 */
export function isValidAt(validUntil: Date, at: Date): boolean {
  return at.getTime() < validUntil.getTime();
}

/** What a stay is priced and refused with: the listing, the stay, its guests, the listing's terms and the nights not free. */
export interface StayRequest {
  listingId: string;
  stay: NightRange;
  guests: number;
  terms: QuoteTerms;
  blockedNights: string[];
  /** The moment the stay is priced; the booking window and the check-in day are judged at it. Now, when absent. */
  at?: Date;
}

/**
 * What a stay would cost, line by line, if the stay can be given: the listing is published, the guests fit, the stay
 * starts today or later and within the listing's booking window, its check-in and check-out days are allowed, it is as
 * long as the listing takes, and no night of it is blocked or taken. A quote gives it, and a booking that changes its
 * dates is priced by the same rules. The lines are the nights, the discount that applies to them when there is one, the
 * extra guests when the listing's fee applies, the cleaning fee, the tourist tax and the platform's share.
 */
export function priceStay({
  listingId,
  stay,
  guests,
  terms,
  blockedNights,
  at = new Date(),
}: StayRequest): IResult<QuoteLine[]> {
  if (!terms.published) return Result.fail(new QuoteListingNotPublished({ listingId }));
  if (!Number.isInteger(guests) || guests < 1) return Result.fail(new GuestsInvalid({ guests }));
  if (guests > terms.capacity) return Result.fail(new GuestsOverCapacity({ guests, capacity: terms.capacity }));

  const today = at.toISOString().slice(0, 10);
  if (stay.from < today) return Result.fail(new CheckInInPast({ checkIn: stay.from, today }));

  const notice = noticeOf(stay.from, today);
  if (!withinBookingWindow(terms.bookingWindow, notice)) {
    return Result.fail(
      new StayOutsideBookingWindow({
        checkIn: stay.from,
        notice,
        minNoticeDays: terms.bookingWindow.minNoticeDays,
        maxAdvanceDays: terms.bookingWindow.maxAdvanceDays,
      }),
    );
  }

  if (!checkInAllowed(terms.arrivalDays, stay.from)) {
    return Result.fail(new CheckInDayNotAllowed({ checkIn: stay.from, weekday: weekdayOf(stay.from) }));
  }
  if (!checkOutAllowed(terms.arrivalDays, stay.to)) {
    return Result.fail(new CheckOutDayNotAllowed({ checkOut: stay.to, weekday: weekdayOf(stay.to) }));
  }

  const nights = stay.nights.length;
  if (nights < terms.minNights || nights > terms.maxNights) {
    return Result.fail(new StayLengthOutOfLimits({ nights, minNights: terms.minNights, maxNights: terms.maxNights }));
  }

  const blocked = new Set(blockedNights);
  const unavailable = stay.nights.find(night => blocked.has(night));
  if (unavailable !== undefined) return Result.fail(new NightUnavailable({ night: unavailable }));

  // Each night is charged its own price. The terms give one price per night of the stay; a night without one is a
  // broken read by the adapter, a programming error, not a refusal the traveller could act on.
  const priceOf = new Map(terms.nightlyPrices.map(price => [price.night, price.nightlyPrice]));
  const nightsAmount = stay.nights.reduce((total, night) => {
    const price = priceOf.get(night);
    if (price === undefined) throw new Error(`The price of the night ${night} was not read`);
    return total + price;
  }, 0);

  const discount = discountLine(nights, nightsAmount, terms.discounts);
  return Result.ok([
    { label: 'Nights', for: 'host', amount: nightsAmount },
    ...(discount ? [discount] : []),
    ...(terms.extraLines ?? []),
    { label: 'Cleaning fee', for: 'host', amount: terms.cleaningFee },
    { label: 'Tourist tax', for: 'external', amount: guests * nights * terms.touristTax },
    { label: 'OpenStay share', for: 'platform', amount: 0 },
  ]);
}

/**
 * The line of the discount that applies to a stay, or none. A stay of 28 nights or more takes the monthly discount
 * instead of the weekly one; one of 7 nights or more the weekly one; a shorter stay none. The discount is on the nights
 * only, never on the cleaning fee or the tourist tax. Its amount is rounded down to the cent before it is made
 * negative, so 10 % of 70 007 cents is −7 000. A discount of zero percent is no discount, so it has no line.
 */
function discountLine(nights: number, nightsAmount: number, discounts: StayDiscounts): QuoteLine | undefined {
  const monthly = nights >= MONTHLY_STAY_NIGHTS;
  const percent = monthly ? discounts.monthlyPercent : nights >= WEEKLY_STAY_NIGHTS ? discounts.weeklyPercent : 0;
  if (percent === 0) return undefined;
  // `0 - x` rather than `-x`: a discount of nothing is zero, never negative zero.
  const amount = 0 - Math.floor((nightsAmount * percent) / 100);
  return { label: monthly ? 'Monthly discount' : 'Weekly discount', for: 'host', amount };
}
