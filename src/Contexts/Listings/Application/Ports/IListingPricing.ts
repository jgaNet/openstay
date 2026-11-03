import { ListingPricingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/**
 * The pricing terms of listings, asked of Pricing through a port Listings owns (ADR 45): the discounts and the extra guest fee a
 * screen shows with a listing. Pricing keeps them; Listings keeps no copy, and answers the screens from Pricing's read model.
 */
export interface IListingPricing {
  /** The terms of each listing asked, by listing id; a listing never priced has none (no discount, no extra guest fee). */
  findTerms(listingIds: string[]): Promise<Map<string, ListingPricingView>>;
}
