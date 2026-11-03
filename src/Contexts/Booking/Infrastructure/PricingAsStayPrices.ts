import { ExecutionContext } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import {
  ExtraGuestTerms,
  IStayPrices,
  LastMinuteTerms,
  PromotionCodeTerms,
} from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';
import { IPromotionCodeTerms } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeTerms';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeUses';

/** IStayPrices answered from Pricing's read ports and its use port, in Booking's words. */
export class PricingAsStayPrices implements IStayPrices {
  constructor(
    private fees: IExtraGuestFees,
    private discounts: ILastMinuteDiscounts,
    private codes: IPromotionCodeTerms,
    private codeUses: IPromotionCodeUses<ExecutionContext>,
  ) {}

  async extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null> {
    const fee = await this.fees.findOfListing(listingId);
    return fee ? { fromGuests: fee.fromGuests, perGuestPerNight: fee.perGuestPerNight } : null;
  }

  async lastMinuteOf(listingId: string): Promise<LastMinuteTerms | null> {
    const discount = await this.discounts.findLastMinuteOfListing(listingId);
    return discount ? { withinDays: discount.withinDays, percent: discount.percent } : null;
  }

  async promotionCodeOf(listingId: string, code: string): Promise<PromotionCodeTerms | null> {
    const terms = await this.codes.termsOf({ listingId, code });
    return terms ? { code: terms.code, percent: terms.percent, usesLeft: terms.usesLeft } : null;
  }

  usePromotionCode(
    { listingId, code }: { listingId: string; code: string },
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    return this.codeUses.use({ listingId, code }, context);
  }
}
