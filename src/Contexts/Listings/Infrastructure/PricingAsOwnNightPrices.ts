import { IOwnNightPrices } from '@Contexts/Listings/Application/Ports/IOwnNightPrices';
import { NightPrice } from '@Contexts/Listings/Domain/Listing/SeasonalPrices';
import { INightlyPrices } from '@Contexts/Pricing/Domain/Ports/INightlyPrices';

/** IOwnNightPrices answered from Pricing's read port, in Listings' words. */
export class PricingAsOwnNightPrices implements IOwnNightPrices {
  constructor(private nights: INightlyPrices) {}

  async of(listingId: string, nights: string[]): Promise<NightPrice[]> {
    const priced = await this.nights.findNightlyPricesOf(listingId, nights);
    return priced.map(night => ({ date: night.date, nightlyPrice: night.nightlyPrice }));
  }
}
