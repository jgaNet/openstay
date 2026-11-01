import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { seenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { ListingNotSaveable } from '@Contexts/Listings/Domain/Favourites/FavouriteExceptions';

/**
 * Whether a listing may be saved to favourites, by this caller. The rule spans two aggregates (the listing's state
 * and the traveller's favourites), so it is a domain service, not a behaviour of either. A listing the caller does
 * not see, or one that does not exist, is not found; a listing the caller sees but that is not published (a draft
 * of its host's, a suspended or an archived one) is refused, whoever asks.
 */
export function requireSavable(listingId: string, listing: Listing | undefined, callerId: string): IResult {
  if (!listing || !seenBy({ hostId: listing.hostId, status: listing.status }, { id: callerId, memberOf: [] })) {
    return Result.fail(new NotFoundException('Listings', 'Listing not found', { id: listingId }));
  }
  if (listing.status !== ListingStatus.PUBLISHED) {
    return Result.fail(new ListingNotSaveable({ listingId }));
  }
  return Result.ok();
}
