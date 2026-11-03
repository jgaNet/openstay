import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { nightOf } from '@Contexts/Booking/Domain/Night';

import { StayQuotedEvent } from './QuoteEvents';
import {
  CheckInInThePast,
  HostCannotQuoteOwnListing,
  ListingNotPublished,
  NightNotBookable,
  StayLongerThanListingTakes,
  StayShorterThanListingTakes,
  TooManyGuests,
} from './QuoteExceptions';
import { HouseRules, QuoteLine } from './QuoteReadModels';
import { QuoteStay } from './QuoteStay';
import { ArrivalDaysTerms, staysOnArrivalDays } from './ArrivalDays';
import { BookingWindowTerms, stayWithinWindow } from './BookingWindow';
import { stayDiscountLine, StayDiscounts } from './StayDiscount';

/** The price of one night of a stay, YYYY-MM-DD, in cents: what the listing takes for it when the quote is given. */
export interface QuotedNight {
  date: string;
  nightlyPrice: number;
}

/** The terms of a listing a quote freezes: plain values Booking reads through its port, and nothing else of the listing. */
export interface QuotedListing {
  id: string;
  hostId: string;
  /** The city the listing is in: a booking made from the quote carries it, for the city's tourist tax (ADR 42). */
  city: string;
  status: string;
  capacity: number;
  nightlyPrice: number;
  cleaningFee: number;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  /** The tourist tax per guest and per night, in cents. */
  touristTax: number;
  /** The house rules as the listing states them today; the quote keeps the copy it is given with. */
  houseRules: HouseRules;
  /** The price of each night of the stay, as the listing states them today: the quote sums them into its nights line. */
  nightlyPrices: QuotedNight[];
  /** The weekly and the monthly discounts as the listing states them today: the quote computes the one that applies. */
  discounts: StayDiscounts;
  /** The window the listing takes a stay in, as the listing states it today: a quote refuses a stay outside it. */
  bookingWindow: BookingWindowTerms;
  /** The weekdays the listing takes a stay to start on and to end on, as it states them today: a quote refuses the rest. */
  arrivalDays: ArrivalDaysTerms;
}

export interface QuoteSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  lines: QuoteLine[];
  validUntil: string;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * Whether the listing takes the stay from the traveller at `at`, with its nights free or not: every refusal a quote
 * gives, in the order it gives them. A hold is refused for the same reasons, so both ask here.
 */
export function stayQuotable({
  listing,
  traveller,
  stay,
  nightsFree,
  at,
}: {
  listing: QuotedListing;
  traveller: Id;
  stay: QuoteStay;
  nightsFree: boolean;
  at: Date;
}): IResult<undefined> {
  if (listing.status !== 'published') return Result.fail(new ListingNotPublished(listing.status));
  if (listing.hostId === traveller.value) return Result.fail(new HostCannotQuoteOwnListing());
  if (stay.guests > listing.capacity) return Result.fail(new TooManyGuests(stay.guests, listing.capacity));
  if (stay.checkIn < nightOf(at)) return Result.fail(new CheckInInThePast(stay.checkIn));
  const inWindow = stayWithinWindow(listing.bookingWindow, stay.checkIn, at);
  if (inWindow.isFailure()) return Result.fail(inWindow.error);
  const onArrivalDays = staysOnArrivalDays(listing.arrivalDays, stay.checkIn, stay.checkOut);
  if (onArrivalDays.isFailure()) return Result.fail(onArrivalDays.error);

  const { nights } = stay;
  if (nights < listing.minNights) return Result.fail(new StayShorterThanListingTakes(nights, listing.minNights));
  if (nights > listing.maxNights) return Result.fail(new StayLongerThanListingTakes(nights, listing.maxNights));
  if (!nightsFree) return Result.fail(new NightNotBookable());
  return Result.ok();
}

/**
 * What a stay would cost, given to one traveller and never changed afterwards. Its lines name every euro: the nights
 * and the cleaning fee for the host, the tourist tax for the city, and the platform's share, which is zero. It is not
 * a booking: a quote never booked is a quote, not a stay that did not happen. A quote is valid until `validUntil`.
 */
export class Quote extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: Id;
  readonly #stay: QuoteStay;
  readonly #cancellationPolicy: string;
  readonly #houseRules: HouseRules;
  readonly #lines: QuoteLine[];
  readonly #validUntil: Date;

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    stay: QuoteStay,
    cancellationPolicy: string,
    houseRules: HouseRules,
    lines: QuoteLine[],
    validUntil: Date,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#stay = stay;
    this.#cancellationPolicy = cancellationPolicy;
    this.#houseRules = houseRules;
    this.#lines = lines;
    this.#validUntil = validUntil;
  }

  /**
   * Gives a quote for a stay, if the listing takes it: published, not the caller's own, the guests and the nights it
   * takes, a check-in that is today or later, and every night free (`nightsFree`, read from the listing's calendar).
   * `at` is the moment the quote is given; the quote is valid for `ttlSeconds` from it. It records that it was given.
   */
  static create({
    listing,
    traveller,
    stay,
    nightsFree,
    ttlSeconds,
    at = new Date(),
  }: {
    listing: QuotedListing;
    traveller: Id;
    stay: QuoteStay;
    nightsFree: boolean;
    ttlSeconds: number;
    at?: Date;
  }): IResult<Quote> {
    const quotable = stayQuotable({ listing, traveller, stay, nightsFree, at });
    if (quotable.isFailure()) return Result.fail(quotable.error);
    const { nights } = stay;

    const priceOf = new Map(listing.nightlyPrices.map(each => [each.date, each.nightlyPrice]));
    const nightsAmount = stay.nightList.reduce((sum, night) => {
      const price = priceOf.get(night);
      if (price === undefined) throw new Error(`The terms of listing ${listing.id} do not price the night ${night}`);
      return sum + price;
    }, 0);

    const discount = stayDiscountLine(nights, nightsAmount, listing.discounts);
    const lines: QuoteLine[] = [
      { label: 'Nights', for: 'host', amount: nightsAmount },
      ...(discount ? [discount] : []),
      { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
      { label: 'Tourist tax', for: 'external', amount: stay.guests * nights * listing.touristTax },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ];

    const quote = new Quote(
      Id.generate(),
      listing.id,
      traveller,
      stay,
      listing.cancellationPolicy,
      { ...listing.houseRules },
      lines,
      new Date(at.getTime() + ttlSeconds * 1000),
      0,
    );
    quote.record(
      StayQuotedEvent.set({ quoteId: quote._id.value, listingId: listing.id, travellerId: traveller.value }),
    );
    return Result.ok(quote);
  }

  /** Rebuilds a quote from storage. It records nothing: a stored quote is not a new fact. */
  static fromSnapshot(snapshot: QuoteSnapshot): Quote {
    const stay = QuoteStay.create({ checkIn: snapshot.checkIn, checkOut: snapshot.checkOut, guests: snapshot.guests });
    if (stay.isFailure()) throw new Error(`Quote ${snapshot.id} holds an invalid stay`);

    return new Quote(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      stay.data,
      snapshot.cancellationPolicy,
      { ...snapshot.houseRules },
      snapshot.lines.map(line => ({ ...line })),
      new Date(snapshot.validUntil),
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  get travellerId(): Id {
    return this.#travellerId;
  }

  get stay(): QuoteStay {
    return this.#stay;
  }

  get lines(): QuoteLine[] {
    return this.#lines.map(line => ({ ...line }));
  }

  get cancellationPolicy(): string {
    return this.#cancellationPolicy;
  }

  /** The house rules the listing showed when the quote was given: a copy, frozen with the quote. */
  get houseRules(): HouseRules {
    return { ...this.#houseRules };
  }

  get validUntil(): Date {
    return this.#validUntil;
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId.value,
      checkIn: this.#stay.checkIn,
      checkOut: this.#stay.checkOut,
      guests: this.#stay.guests,
      cancellationPolicy: this.#cancellationPolicy,
      houseRules: this.houseRules,
      lines: this.lines,
      validUntil: this.#validUntil.toISOString(),
      version: this.version,
    };
  }
}
