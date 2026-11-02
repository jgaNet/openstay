import { IResult } from '@Architecture/Domain';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/**
 * Takes one use of a promotion code, for a booking Booking is making. Booking asks it through its StayPrices port
 * (docs/adr/0045-promotion-codes.md). It answers the code whose use was taken, so that the caller records its events in its own
 * transaction. A code that is unknown or has no use left is refused, with Pricing's exception.
 */
export interface IPromotionCodeUses {
  takeUse(listingId: string, code: string): Promise<IResult<PromotionCode>>;
}
