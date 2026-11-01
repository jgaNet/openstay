import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * Who sees a listing: anyone, signed in or not, once it is published; otherwise its host alone. To anyone else
 * a draft, a suspended or an archived listing does not exist, so the handlers answer it as not found.
 */
export function isSeenBy(listing: { hostId: string; status: ListingStatus }, viewerId: string | undefined): boolean {
  if (listing.status === ListingStatus.PUBLISHED) return true;
  return viewerId !== undefined && listing.hostId === viewerId;
}
