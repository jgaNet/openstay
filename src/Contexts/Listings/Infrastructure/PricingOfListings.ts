import { IListingPricing } from '@Contexts/Listings/Application/Ports/IListingPricing';
import { ListingPricingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IListingPriceQueries } from '@Contexts/Pricing/Domain/ListingPrices/Ports/IListingPriceQueries';

/**
 * Answers Listings' IListingPricing from Pricing's read model: the discounts, the extra guest fee and the last-minute discount each
 * listing states. Listings
 * owns the question and the screens; Pricing owns the prices, and this is the only place they are read here (ADR 45).
 */
export class PricingOfListings implements IListingPricing {
  constructor(private readonly prices: IListingPriceQueries) {}

  async findTerms(listingIds: string[]): Promise<Map<string, ListingPricingView>> {
    const terms = await this.prices.findTerms(listingIds);
    return new Map(
      [...terms].map(([listingId, each]) => [
        listingId,
        {
          discounts: { ...each.discounts },
          extraGuests: each.extraGuests ? { ...each.extraGuests } : null,
          lastMinute: each.lastMinute ? { ...each.lastMinute } : null,
        },
      ]),
    );
  }
}
