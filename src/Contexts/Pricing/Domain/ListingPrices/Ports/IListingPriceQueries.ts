import { IResult } from '@Architecture/Domain';

import { NightlyPrice, PriceLine, PricingTermsView } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

/** A stay as a price is asked for it: its check-in, its check-out (not included) and its guests. */
export interface StayOfListing {
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * What a stay costs as Pricing states it: its lines, the price of each of its nights before any discount (the nights line is their
 * sum), and the promotion code (in capitals) when it is the discount that applies.
 */
export interface StayPricingView {
  lines: PriceLine[];
  nightlyPrices: NightlyPrice[];
  promotionCode: string | null;
}

/**
 * The prices of the listings as read models, for the screens and for the other contexts that ask. Never an aggregate. Each
 * answer is computed from the prices the host set and from the listing's nightly price, which the asking side gives: Pricing
 * keeps no copy of it.
 */
export interface IListingPriceQueries {
  /** The pricing terms of each listing asked: a listing never priced carries no discount, no extra guest fee and no last-minute discount. */
  findTerms(listingIds: string[]): Promise<Map<string, PricingTermsView>>;
  /** The price of each night from `from` up to `to` (not included), in date order, with the nightly price where none is set. */
  findNightlyPrices(listingId: string, from: string, to: string, nightlyPrice: number): Promise<NightlyPrice[]>;
  /**
   * The lines a stay costs: its nights, the discount that applies to them and the extra guests, as Pricing states them. `at` is the
   * moment the stay is priced: a last-minute discount counts the days from its UTC day to the check-in. `code`, when given, is a
   * promotion code of the listing: a code the listing does not have, or with no use left, is a failed Result (ADR 47).
   */
  findStayLines(
    listingId: string,
    nightlyPrice: number,
    stay: StayOfListing,
    at: Date,
    code: string | null,
  ): Promise<IResult<StayPricingView>>;
}
