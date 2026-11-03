import { ILastMinute, LastMinuteView } from '@Contexts/Listings/Application/Ports/ILastMinute';
import { ILastMinuteDiscounts } from '@Contexts/Pricing/Domain/Ports/ILastMinuteDiscounts';

/** ILastMinute answered from Pricing's read port, in Listings' words. */
export class PricingAsLastMinute implements ILastMinute {
  constructor(private discounts: ILastMinuteDiscounts) {}

  async of(listingId: string): Promise<LastMinuteView | null> {
    const discount = await this.discounts.findLastMinuteOfListing(listingId);
    return discount ? { withinDays: discount.withinDays, percent: discount.percent } : null;
  }
}
