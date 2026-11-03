import { NightlyPrice, PriceLine, PricingTermsView } from '@Contexts/Pricing/Domain/ListingPrices/PricingReadModels';

/** A stay as a price is asked for it: its check-in, its check-out (not included) and its guests. */
export interface StayOfListing {
  checkIn: string;
  checkOut: string;
  guests: number;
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
   * moment the stay is priced: a last-minute discount counts the days from its UTC day to the check-in.
   */
  findStayLines(listingId: string, nightlyPrice: number, stay: StayOfListing, at: Date): Promise<PriceLine[]>;
}
