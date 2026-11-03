import { ExtraGuestTerms, IStayPrices, LastMinuteTerms } from '@Contexts/Booking/Application/Ports/IStayPrices';
import { IExtraGuestFees } from '@Contexts/Pricing/Domain/Ports/IExtraGuestFees';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';

/** IStayPrices answered from Pricing's read ports, in Booking's words. */
export class PricingAsStayPrices implements IStayPrices {
  constructor(
    private fees: IExtraGuestFees,
    private discounts: ILastMinuteDiscounts,
  ) {}

  async extraGuestsOf(listingId: string): Promise<ExtraGuestTerms | null> {
    const fee = await this.fees.findOfListing(listingId);
    return fee ? { fromGuests: fee.fromGuests, perGuestPerNight: fee.perGuestPerNight } : null;
  }

  async lastMinuteOf(listingId: string): Promise<LastMinuteTerms | null> {
    const discount = await this.discounts.findLastMinuteOfListing(listingId);
    return discount ? { withinDays: discount.withinDays, percent: discount.percent } : null;
  }
}
