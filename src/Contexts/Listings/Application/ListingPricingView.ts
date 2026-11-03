import {
  ListingDetailView,
  ListingPricingView,
  ListingView,
} from '@Contexts/Listings/Domain/Listing/ListingReadModels';

/** The terms of a listing that has none set in Pricing: no discount, no extra guest fee and no last-minute discount. */
const UNSET: ListingPricingView = {
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  extraGuests: null,
  lastMinute: null,
};

/** A listing as a screen reads it, with the pricing terms Pricing answers for it. */
export function withPricing(listing: ListingView, terms: Map<string, ListingPricingView>): ListingDetailView {
  return { ...listing, ...(terms.get(listing.id) ?? UNSET) };
}
