import { BookingModeValue } from '@Contexts/Listings/Domain/Listing/BookingMode';
import { ListingDescriptionValue } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { StayLimitsValue } from '@Contexts/Listings/Domain/Listing/StayLimits';
import { TouristTaxValue } from '@Contexts/Listings/Domain/Listing/TouristTax';

export type ListingStatus = 'draft' | 'published' | 'suspended' | 'archived';
export const LISTING_STATUSES: readonly ListingStatus[] = ['draft', 'published', 'suspended', 'archived'];

/** What the repository stores of a listing, and rebuilds it from. */
export interface ListingSnapshot extends ListingDescriptionValue, StayLimitsValue, TouristTaxValue, BookingModeValue {
  id: string;
  hostId: string;
  status: ListingStatus;
  draftedAt: string;
  firstPublishedAt: string | null;
  version: number;
}
