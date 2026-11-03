import {
  ListingDetailView,
  ListingPricingView,
  ListingView,
} from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/** The terms of a listing that has none set in Pricing: no discount, and no extra guest fee. */
const UNSET: ListingPricingView = { discounts: { weeklyPercent: 0, monthlyPercent: 0 }, extraGuests: null };

/** A listing as a screen reads it, with the pricing terms Pricing answers for it. */
export function withPricing(listing: ListingView, terms: Map<string, ListingPricingView>): ListingDetailView {
  return { ...listing, ...(terms.get(listing.id) ?? UNSET) };
}
