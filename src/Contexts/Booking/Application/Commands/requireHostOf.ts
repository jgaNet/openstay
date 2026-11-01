import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NotTheHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';

/**
 * The listing, when the caller is its host. A listing the caller does not see is not found, as for an id that was
 * never used; one the caller sees but does not host is refused as not theirs. The host is the listing's own fact,
 * read through the port (ListingTerms), so Booking never asks Accounts or Listings' application.
 */
export async function requireHostOf(
  listings: IListingTerms,
  listingId: string,
  callerId: string,
): Promise<IResult<ListingTerms>> {
  const listing = await listings.visibleTo(listingId, callerId);
  if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found', { id: listingId }));
  if (listing.hostId !== callerId) return Result.fail(new NotTheHost({ listingId }));
  return Result.ok(listing);
}
