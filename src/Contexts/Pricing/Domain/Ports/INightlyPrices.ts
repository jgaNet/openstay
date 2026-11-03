import { NightPriceFields } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';

/**
 * The read port of Pricing that other contexts ask for the nights a host priced one by one (feature 45): each a season of one night,
 * that replaces what an earlier season said for it. Answered from what is stored, read when it is asked and never cached. The asking
 * context translates the answer through a port it owns.
 */
export interface INightlyPrices {
  /** The nights asked for that the host priced one by one, in date order: none for a listing never priced so. */
  findNightlyPricesOf(listingId: string, nights: string[]): Promise<NightPriceFields[]>;
}
