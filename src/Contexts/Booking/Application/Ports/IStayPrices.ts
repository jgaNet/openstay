import { QuoteLine, StayDiscounts } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * What a stay is priced with, in Booking's words: its guests, its nights and the first of them, the day it is asked for, the
 * nights' amount in cents before any discount, and the discounts the listing states for longer stays.
 */
export interface StayPriceAsk {
  guests: number;
  nights: number;
  /** The first night of the stay, as YYYY-MM-DD. */
  checkIn: string;
  /** The day the stay is asked for, as YYYY-MM-DD, in UTC. */
  today: string;
  /** The nights of the stay at their prices, in cents, before any discount. */
  nightsAmount: number;
  discounts: StayDiscounts;
}

/**
 * The price lines a stay adds beyond its nights, as Pricing says them for the listing: the discount that applies (the largest
 * of the listing's, Pricing's rule) and the extra guests, when the listing's fee applies (docs/adr/0043-the-extra-guest-fee.md,
 * docs/adr/0044-the-last-minute-discount.md). Booking owns this port; its adapter answers it from Pricing's read side, and the
 * quote keeps the lines it was given with.
 */
export interface IStayPrices {
  /** The lines, in order, of a stay at the listing; none when no line applies. */
  linesOf(listingId: string, stay: StayPriceAsk): Promise<QuoteLine[]>;
}
