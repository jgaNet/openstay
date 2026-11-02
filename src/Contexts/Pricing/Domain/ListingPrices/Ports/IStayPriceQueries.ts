import { IResult } from '@Architecture/Domain';

import { StayAsk, StayPrice } from '@Contexts/Pricing/Domain/ListingPrices/stayLines';

/**
 * What a stay adds to its price beyond its nights, as the listing's prices say today: the discount that applies, the extra
 * guests, and the promotion code the discount came from, if any. Booking asks it through its own StayPrices port, and a quote
 * keeps what it read; the rules of each line are Pricing's (stayLines, extraGuestLines, the promotion code). A code that is
 * given but is not usable refuses the answer.
 */
export interface IStayPriceQueries {
  /** The price lines a stay adds for the listing, in order, and the code whose discount applies; `code` is the spelling a host gave. */
  stayPrice(listingId: string, stay: StayAsk, code?: string): Promise<IResult<StayPrice>>;
}
