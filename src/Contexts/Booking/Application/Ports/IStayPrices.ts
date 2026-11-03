import { ExecutionContext } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

/** The fee a listing asks for each guest above the ones its price includes, as a quote reads it. */
export interface ExtraGuestTerms {
  /** How many guests the price includes. */
  fromGuests: number;
  /** Cents per guest above `fromGuests` and per night. */
  perGuestPerNight: number;
}

/** The last-minute discount of a listing, as a quote reads it: a percentage for the stays that start within some days of today. */
export interface LastMinuteTerms {
  /** A stay whose check-in is at most this many days from today takes the discount. */
  withinDays: number;
  /** The percentage taken off the nights of such a stay. */
  percent: number;
}

/** A promotion code of a listing, as a quote reads it: its text in capitals, the percentage it gives and the uses left (feature 43). */
export interface PromotionCodeTerms {
  code: string;
  percent: number;
  usesLeft: number;
}

/** A night a host priced one by one, as a quote reads it (feature 45). */
export interface OwnNightPrice {
  date: string;
  nightlyPrice: number;
}

/**
 * What a quote asks Pricing for the price of a stay beyond the nights: the fee per extra guest, the last-minute discount and a
 * promotion code. Pricing decides them; Booking asks in its own words, through this port, answered by an adapter over Pricing's ports,
 * when the quote is given and never cached. A quote freezes the answer. A booking made with a code asks Pricing to take one of its uses
 * through the same port (feature 43, ADR 47).
 */
export interface IStayPrices {
  /** The fee of the listing, or null until its host sets one. */
  extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null>;

  /** The last-minute discount of the listing, or null until its host sets one. */
  lastMinuteOf(listingId: string): Promise<LastMinuteTerms | null>;

  /** The nights asked for that the host priced one by one: each replaces what a season said for it (feature 45). */
  nightPricesOf(listingId: string, nights: string[]): Promise<OwnNightPrice[]>;

  /** The code of the listing with this text (any case), or null when it has none with it. */
  promotionCodeOf(listingId: string, code: string): Promise<PromotionCodeTerms | null>;

  /** Takes one use of the code, in the booking's own transaction: refused, or a conflict, when it has no use left or lost a race. */
  usePromotionCode(
    { listingId, code }: { listingId: string; code: string },
    context: ExecutionContext,
  ): Promise<IResult<unknown>>;
}
