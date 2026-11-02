import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * The price lines a stay adds beyond its nights, as Pricing says them for the listing: the extra guests, when the listing's
 * fee applies (docs/adr/0043-the-extra-guest-fee.md). Booking owns this port; its adapter answers it from Pricing's read side,
 * and the quote keeps the lines it was given with.
 */
export interface IStayPrices {
  /** The lines, in order, of a stay of this many guests and nights at the listing; none when no line applies. */
  linesOf(listingId: string, stay: { guests: number; nights: number }): Promise<QuoteLine[]>;
}
