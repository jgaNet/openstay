import { PriceLine } from '@Contexts/Pricing/Domain/ListingPrices/extraGuestLines';
import { StayAsk } from '@Contexts/Pricing/Domain/ListingPrices/stayLines';

/**
 * What a stay adds to its price beyond its nights, as the listing's prices say today: the discount that applies and the
 * extra guests. Booking asks it through its own StayPrices port, and a quote keeps what it read; the rules of each line are
 * Pricing's (stayLines, extraGuestLines).
 */
export interface IStayPriceQueries {
  /** The lines a stay adds for the listing, in order; none when no line applies. */
  stayLines(listingId: string, stay: StayAsk): Promise<PriceLine[]>;
}
