import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';

/**
 * What a stay adds to its price beyond its nights, as the listing's prices say today. Booking asks it through its own
 * StayPrices port, and a quote keeps what it read; the rule of each line is Pricing's, in extraGuestLines.
 */
export interface IStayPriceQueries {
  /** The lines a stay of this many guests and nights adds for the listing, in order; none when no line applies. */
  extraGuestLines(listingId: string, stay: { guests: number; nights: number }): Promise<PriceLine[]>;
}
