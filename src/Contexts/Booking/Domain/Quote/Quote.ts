import { Currency, DEFAULT_CURRENCY } from '@SharedKernel/Domain/Money';
import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { nightOf } from '@Contexts/Booking/Domain/Night';

import { StayQuotedEvent } from './QuoteEvents';
import {
  CheckInInThePast,
  FreeStayTooLong,
  HostCannotQuoteOwnListing,
  InvalidCardFee,
  ListingNotPublished,
  NightNotBookable,
  StayLongerThanListingTakes,
  StayShorterThanListingTakes,
  TooManyGuests,
  TooManyAttendees,
  TooManySleepers,
  EventTooLong,
} from './QuoteExceptions';
import { CARD_FEE_LABEL, HouseRules, QuoteLine, QuoteNight, totalOf } from './QuoteReadModels';
import { QuoteStay } from './QuoteStay';
import { ArrivalDaysTerms, staysOnArrivalDays } from './ArrivalDays';
import { BookingWindowTerms, stayWithinWindow } from './BookingWindow';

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
  /** The currency every amount of the listing is in, ISO 4217: the quote's, and the booking's made from it; the euro when not stated (ADR 86). */
  currency?: string;
  cancellationPolicy: string;
  minNights: number;
  maxNights: number;
  /** The tourist tax per guest and per night, in cents. */
  touristTax: number;
  /** The house rules as the listing states them today; the quote keeps the copy it is given with. */
  houseRules: HouseRules;
  /** The window the listing takes a stay in, as the listing states it today: a quote refuses a stay outside it. */
  bookingWindow: BookingWindowTerms;
  /** The weekdays the listing takes a stay to start on and to end on, as it states them today: a quote refuses the rest. */
  arrivalDays: ArrivalDaysTerms;
  /** Whether the host hosts for free (the free-hosting storm): every line of the stay is 0. Left out, it is let for a price. */
  free?: boolean;
  /** The longest free stay the host takes, in nights; null or left out while the listing is let for a price. */
  freeMaxNights?: number | null;
  /**
   * What the listing is as an event venue (the event-venues storm): the people it receives, those it sleeps. A venue's guests are the
   * people it receives, not those it sleeps; its tourist tax is owed per sleeper. Null or left out for a home.
   */
  venue?: VenueTerms | null;
}

/**
 * A listing as an event venue, as Booking reads it (the event-venues storm): the people it receives, those it sleeps, the events it
 * takes, and the deposit its host asks, in the listing's currency's minor unit (0 for none).
 */
export interface VenueTerms {
  attendees: number;
  sleeps: number;
  eventTypes: string[];
  deposit: number;
}

/** The longest event a venue is let for, in days (the event-venues storm). */
export const EVENT_MAX_DAYS = 3;

export interface QuoteSnapshot {
  id: string;
  listingId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  /** The children among the guests (feature 91, ADR 90); 0 for a quote given before children were kept. */
  children: number;
  /** How many of the guests sleep, at an event venue (the event-venues storm); 0 or left out for a quote given before. */
  sleepers?: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
  lines: QuoteLine[];
  nightlyPrices: QuoteNight[];
  validUntil: string;
  /** The promotion code (in capitals) whose discount the quote applied, or `null` (ADR 47). */
  code: string | null;
  /** The currency every amount of the quote is in, ISO 4217 (ADR 86). */
  currency: string;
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
  /** The traveller asking; none for a price read by anyone (ADR 102), to whom the host's own-listing rule does not apply. */
  traveller?: Id;
  stay: QuoteStay;
  nightsFree: boolean;
  at: Date;
}): IResult<undefined> {
  if (listing.status !== 'published') return Result.fail(new ListingNotPublished(listing.status));
  if (traveller && listing.hostId === traveller.value) return Result.fail(new HostCannotQuoteOwnListing());
  if (listing.venue) {
    if (stay.guests > listing.venue.attendees)
      return Result.fail(new TooManyAttendees(stay.guests, listing.venue.attendees));
    if (stay.sleepers > listing.venue.sleeps)
      return Result.fail(new TooManySleepers(stay.sleepers, listing.venue.sleeps));
  } else if (stay.guests > listing.capacity) return Result.fail(new TooManyGuests(stay.guests, listing.capacity));
  if (stay.checkIn < nightOf(at)) return Result.fail(new CheckInInThePast(stay.checkIn));
  const inWindow = stayWithinWindow(listing.bookingWindow, stay.checkIn, at);
  if (inWindow.isFailure()) return Result.fail(inWindow.error);
  const onArrivalDays = staysOnArrivalDays(listing.arrivalDays, stay.checkIn, stay.checkOut);
  if (onArrivalDays.isFailure()) return Result.fail(onArrivalDays.error);

  const { nights } = stay;
  if (nights < listing.minNights) return Result.fail(new StayShorterThanListingTakes(nights, listing.minNights));
  if (nights > listing.maxNights) return Result.fail(new StayLongerThanListingTakes(nights, listing.maxNights));
  if (listing.venue && nights > EVENT_MAX_DAYS) return Result.fail(new EventTooLong(nights, EVENT_MAX_DAYS));
  if (listing.free && listing.freeMaxNights != null && nights > listing.freeMaxNights)
    return Result.fail(new FreeStayTooLong(nights, listing.freeMaxNights));
  if (!nightsFree) return Result.fail(new NightNotBookable());
  return Result.ok();
}

/**
 * The lines of a stay, in the listing's currency: what Pricing states (the nights, the discount that applies and the extra
 * guests, ADR 45), the cleaning fee for the host, the tourist tax for the city (as Pricing states it, else the host's figure
 * per guest and night), and the platform's share, which is zero. A quote keeps them (`Quote.create`); a price read by anyone
 * answers them without keeping anything (ADR 102). The card fee, when the country passes it on, is added after, on their total.
 */
export function stayLines({
  listing,
  stay,
  prices,
  touristTax,
}: {
  listing: Pick<QuotedListing, 'cleaningFee' | 'touristTax' | 'free' | 'venue'>;
  stay: QuoteStay;
  prices: QuoteLine[];
  touristTax?: number;
}): QuoteLine[] {
  // A free stay costs nothing: its nights, its cleaning, its tourist tax and the platform's share are all 0 (the free-hosting storm).
  if (listing.free) {
    return [
      { label: 'Nights', for: 'host', amount: 0 },
      { label: 'Cleaning fee', for: 'host', amount: 0 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
      { label: 'Platform share', for: 'platform', amount: 0 },
    ];
  }
  return [
    ...prices.map(line => ({ ...line })),
    { label: 'Cleaning fee', for: 'host', amount: listing.cleaningFee },
    // At a venue the tourist tax is owed per sleeper and night, not per person received (the event-venues storm).
    {
      label: 'Tourist tax',
      for: 'external',
      amount: touristTax ?? (listing.venue ? stay.sleepers : stay.guests) * stay.nights * listing.touristTax,
    },
    { label: 'Platform share', for: 'platform', amount: 0 },
  ];
}

/**
 * What a stay would cost, given to one traveller and never changed afterwards. Its lines name every amount, in the listing's currency (ADR 86): the nights, the
 * discount that applies to them and the extra guests, as Pricing states them (ADR 45); the cleaning fee for the host, the
 * tourist tax for the city, and the platform's share, which is zero. It is not
 * a booking: a quote never booked is a quote, not a stay that did not happen. A quote is valid until `validUntil`.
 */
export class Quote extends AggregateRoot {
  readonly #listingId: string;
  readonly #travellerId: Id;
  readonly #stay: QuoteStay;
  readonly #cancellationPolicy: string;
  readonly #houseRules: HouseRules;
  readonly #lines: QuoteLine[];
  readonly #nightlyPrices: QuoteNight[];
  readonly #validUntil: Date;
  readonly #code: string | null;
  readonly #currency: Currency;

  private constructor(
    id: Id,
    listingId: string,
    travellerId: Id,
    stay: QuoteStay,
    cancellationPolicy: string,
    houseRules: HouseRules,
    lines: QuoteLine[],
    nightlyPrices: QuoteNight[],
    validUntil: Date,
    code: string | null,
    currency: Currency,
    version: number,
  ) {
    super(id, version);
    this.#currency = currency;
    this.#listingId = listingId;
    this.#travellerId = travellerId;
    this.#stay = stay;
    this.#cancellationPolicy = cancellationPolicy;
    this.#houseRules = houseRules;
    this.#lines = lines;
    this.#nightlyPrices = nightlyPrices;
    this.#validUntil = validUntil;
    this.#code = code;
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
    prices,
    nightlyPrices,
    promotionCode = null,
    touristTax,
    ttlSeconds,
    at,
  }: {
    listing: QuotedListing;
    traveller: Id;
    stay: QuoteStay;
    nightsFree: boolean;
    /** The lines Pricing states for the stay: its nights, the discount that applies and the extra guests (ADR 45). */
    prices: QuoteLine[];
    /** The price of each night of the stay before any discount, as Pricing states it: they add up to the nights line of `prices`. */
    nightlyPrices: QuoteNight[];
    /** The promotion code whose discount the quote applied, in capitals, or `null` (ADR 47). */
    promotionCode?: string | null;
    /**
     * The tourist tax of the stay in cents, as Pricing states it: each night by the city's rule in force on it (feature 91, ADR 90; feature 92,
     * ADR 91). Without it, the host's figure per guest and night applies to every night.
     */
    touristTax?: number;
    ttlSeconds: number;
    at: Date;
  }): IResult<Quote> {
    const quotable = stayQuotable({ listing, traveller, stay, nightsFree, at });
    if (quotable.isFailure()) return Result.fail(quotable.error);
    const currency = Currency.create(listing.currency ?? DEFAULT_CURRENCY);
    if (currency.isFailure()) return Result.fail(currency.error);

    const lines = stayLines({ listing, stay, prices, touristTax });

    const quote = new Quote(
      Id.generate(),
      listing.id,
      traveller,
      stay,
      listing.cancellationPolicy,
      { ...listing.houseRules },
      lines,
      nightlyPrices.map(night => ({ ...night })),
      new Date(at.getTime() + ttlSeconds * 1000),
      promotionCode,
      currency.data,
      0,
    );
    quote.record(
      StayQuotedEvent.set({ quoteId: quote._id.value, listingId: listing.id, travellerId: traveller.value }),
    );
    return Result.ok(quote);
  }

  /** Rebuilds a quote from storage. It records nothing: a stored quote is not a new fact. */
  static fromSnapshot(snapshot: QuoteSnapshot): Quote {
    const stay = QuoteStay.create({
      checkIn: snapshot.checkIn,
      checkOut: snapshot.checkOut,
      guests: snapshot.guests,
      children: snapshot.children,
      sleepers: snapshot.sleepers ?? 0,
    });
    if (stay.isFailure()) throw new Error(`Quote ${snapshot.id} holds an invalid stay`);
    const currency = Currency.create(snapshot.currency);
    if (currency.isFailure()) throw new Error(`Quote ${snapshot.id} holds an unknown currency`);

    return new Quote(
      new Id(snapshot.id),
      snapshot.listingId,
      new Id(snapshot.travellerId),
      stay.data,
      snapshot.cancellationPolicy,
      { ...snapshot.houseRules },
      snapshot.lines.map(line => ({ ...line })),
      snapshot.nightlyPrices.map(night => ({ ...night })),
      new Date(snapshot.validUntil),
      snapshot.code,
      currency.data,
      snapshot.version,
    );
  }

  /**
   * Passes the provider's card fee on to the traveller (feature 90): the quote gains the line `cardFee`, for `external`, of `amount`
   * cents, inside its total. The amount is the provider's fee on the whole payment, which Pricing states from the quote's other
   * lines; a quote has the line once, or not at all.
   */
  passCardFee(amount: number): IResult<undefined> {
    if (!Number.isInteger(amount) || amount < 1) return Result.fail(new InvalidCardFee(amount));
    if (this.#lines.some(line => line.label === CARD_FEE_LABEL)) return Result.fail(new InvalidCardFee(amount));
    this.#lines.push({ label: CARD_FEE_LABEL, for: 'external', amount });
    return Result.ok();
  }

  /** What the quote costs without the card fee line: the sum of its other lines, which the provider's fee is asked on. */
  get totalWithoutCardFee(): number {
    return totalOf(this.#lines.filter(line => line.label !== CARD_FEE_LABEL));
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

  /** The price of each night of the stay before any discount, in date order: they add up to the nights line. */
  get nightlyPrices(): QuoteNight[] {
    return this.#nightlyPrices.map(night => ({ ...night }));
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

  /** The promotion code whose discount the quote applied, in capitals, or `null`: a booking made from the quote takes one use of it. */
  get code(): string | null {
    return this.#code;
  }

  /** The currency every amount of the quote is in: the listing's when it was given (ADR 86). */
  get currency(): Currency {
    return this.#currency;
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      travellerId: this.#travellerId.value,
      checkIn: this.#stay.checkIn,
      checkOut: this.#stay.checkOut,
      guests: this.#stay.guests,
      children: this.#stay.children,
      sleepers: this.#stay.sleepers,
      cancellationPolicy: this.#cancellationPolicy,
      houseRules: this.houseRules,
      lines: this.lines,
      nightlyPrices: this.nightlyPrices,
      validUntil: this.#validUntil.toISOString(),
      code: this.#code,
      currency: this.#currency.code,
      version: this.version,
    };
  }
}
