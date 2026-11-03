import { NightPrice } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';

/**
 * What Listings asks about a listing's nights to show their prices: the nights its host priced one by one, which Pricing keeps
 * (feature 45), each a season of one night that replaces what a season said for it. Listings asks in its own words, through this
 * port, answered by an adapter over Pricing's read port; read when the query runs, and never cached.
 */
export interface IOwnNightPrices {
  /** The nights asked for that the host priced one by one, in date order: none for a listing never priced so. */
  of(listingId: string, nights: string[]): Promise<NightPrice[]>;
}
