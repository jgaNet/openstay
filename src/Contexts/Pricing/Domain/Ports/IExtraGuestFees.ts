import { ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';

/**
 * The read port of Pricing that other contexts ask for the fee a listing asks for each guest above the ones its price includes.
 * Answered from what is stored, read when it is asked and never cached. The asking context translates the answer through a port
 * it owns.
 */
export interface IExtraGuestFees {
  /** The fee of the listing, or null until its host sets one (and for a listing that does not exist). */
  findOfListing(listingId: string): Promise<ExtraGuestFeeFields | null>;
}
