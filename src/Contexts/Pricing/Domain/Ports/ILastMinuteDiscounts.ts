import { LastMinuteDiscountFields } from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';

/**
 * The read port of Pricing that other contexts ask for the last-minute discount a listing gives. Answered from what is stored, read
 * when it is asked and never cached. The asking context translates the answer through a port it owns.
 */
export interface ILastMinuteDiscounts {
  /** The discount of the listing, or null until its host sets one (and for a listing that does not exist). */
  findLastMinuteOfListing(listingId: string): Promise<LastMinuteDiscountFields | null>;
}
