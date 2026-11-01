import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { day } from '@Contexts/Booking/Domain/Calendar/Nights';
import { StayQuotedEvent } from '@Contexts/Booking/Domain/Quote/Events/QuoteEvents';
import {
  CheckInInThePast,
  ListingNotPublished,
  NightsNotAvailable,
  OwnListing,
  StayLengthNotTaken,
  TooManyGuests,
} from '@Contexts/Booking/Domain/Quote/QuoteExceptions';
import { linesOf, QUOTE_LINE_FOR, QuotedTerms, QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';
import { InvalidGuests } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { Stay } from '@Contexts/Booking/Domain/Search/Stay';

/** What the repository stores of a quote, and rebuilds it from. */
export interface QuoteSnapshot {
  id: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  cancellationPolicy: string;
  quotedAt: string;
  validUntil: string;
  version: number;
}

/** The listing a quote is asked of, as Booking reads it when the quote is given. */
export interface QuotableListing extends QuotedTerms {
  id: string;
  hostId: string;
  status: string;
  capacity: number;
  minNights: number;
  maxNights: number;
}

/**
 * What a stay would cost, line by line, as the listing's terms were when it was given (storm hot spot:
 * its own aggregate, never changed, not a booking). A traveller other than the listing's host asks it
 * of a published listing, for nights it can give, for a stay it takes; it is valid for a while.
 */
export class Quote extends AggregateRoot {
  private constructor(
    id: Id,
    readonly travellerId: Id,
    readonly listingId: string,
    readonly stay: Stay,
    readonly guests: number,
    private readonly _lines: QuoteLine[],
    readonly cancellationPolicy: string,
    readonly quotedAt: Date,
    readonly validUntil: Date,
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

  /**
   * Gives a quote. `takenNights` are the nights of the stay the listing's calendar cannot give;
   * `validFor` is how long it is valid, in seconds; the time is a parameter.
   */
  static give({
    traveller,
    listing,
    stay,
    guests,
    takenNights,
    validFor,
    now = new Date(),
  }: {
    traveller: Id;
    listing: QuotableListing;
    stay: Stay;
    guests: unknown;
    takenNights: string[];
    validFor: number;
    now?: Date;
  }): IResult<Quote> {
    if (typeof guests !== 'number' || !Number.isInteger(guests) || guests < 1) {
      return Result.fail(new InvalidGuests(guests));
    }
    if (listing.status !== 'published') return Result.fail(new ListingNotPublished(listing.id));
    if (traveller.value === listing.hostId) return Result.fail(new OwnListing(listing.id));
    if (guests > listing.capacity) return Result.fail(new TooManyGuests(guests, listing.capacity));
    const today = now.toISOString().slice(0, 10);
    if (day(stay.value.checkIn)! < day(today)!) return Result.fail(new CheckInInThePast(stay.value.checkIn, today));
    if (!stay.isWithin(listing)) {
      return Result.fail(new StayLengthNotTaken(stay.nights.length, listing.minNights, listing.maxNights));
    }
    if (takenNights.length > 0) return Result.fail(new NightsNotAvailable(listing.id, takenNights));

    const lines = linesOf(listing, stay.nights.length, guests);
    const validUntil = new Date(now.getTime() + validFor * 1000);
    const quote = new Quote(
      Id.generate(),
      traveller,
      listing.id,
      stay,
      guests,
      lines,
      listing.cancellationPolicy,
      now,
      validUntil,
      0,
    );
    quote.record(
      StayQuotedEvent.set({
        quoteId: quote._id.value,
        travellerId: traveller.value,
        listingId: listing.id,
        ...stay.value,
        guests,
        lines: quote.lines,
        total: quote.total,
        cancellationPolicy: listing.cancellationPolicy,
        validUntil: validUntil.toISOString(),
      }),
    );
    return Result.ok(quote);
  }

  static fromSnapshot(snapshot: QuoteSnapshot): Quote {
    const stay = Stay.create(snapshot.checkIn, snapshot.checkOut);
    const linesValid =
      Array.isArray(snapshot.lines) &&
      snapshot.lines.every(line => QUOTE_LINE_FOR.includes(line.for) && Number.isInteger(line.amount));
    if (
      stay.isFailure() ||
      !linesValid ||
      !snapshot.id ||
      !snapshot.travellerId ||
      !snapshot.listingId ||
      !Number.isInteger(snapshot.guests)
    ) {
      throw new Error(`Corrupted quote snapshot ${snapshot.id}`);
    }
    return new Quote(
      new Id(snapshot.id),
      new Id(snapshot.travellerId),
      snapshot.listingId,
      stay.data,
      snapshot.guests,
      snapshot.lines,
      snapshot.cancellationPolicy,
      new Date(snapshot.quotedAt),
      new Date(snapshot.validUntil),
      snapshot.version,
    );
  }

  toSnapshot(): QuoteSnapshot {
    return {
      id: this._id.value,
      travellerId: this.travellerId.value,
      listingId: this.listingId,
      ...this.stay.value,
      guests: this.guests,
      lines: this.lines,
      cancellationPolicy: this.cancellationPolicy,
      quotedAt: this.quotedAt.toISOString(),
      validUntil: this.validUntil.toISOString(),
      version: this.version,
    };
  }
}
