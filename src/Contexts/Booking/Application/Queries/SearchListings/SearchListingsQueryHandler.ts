import { QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { StaySearch, StaySearchFields } from '@Contexts/Booking/Domain/Search/StaySearch';

/**
 * Anyone searches, signed in or not. The search is refused when it makes no sense (no city, a stay with one
 * date, a stay of no night, fewer than one guest); otherwise it answers the published listings of the city
 * that take the guests, in the order the port states, and never sorts them itself.
 *
 * Nights: a listing that cannot give every night of the stay is not found. No calendar blocks or books a
 * night yet, so every listing can give them all; the calendar's check belongs here, through its own port.
 */
export class SearchListingsQueryHandler extends QueryHandler<IListingTerms, StaySearchFields, IResult<FoundListing[]>> {
  async execute(fields: StaySearchFields): Promise<IResult<FoundListing[]>> {
    const search = StaySearch.from(fields);
    if (search.isFailure()) return Result.fail(search.error);

    const listed = await this.queries.publishedIn(search.data.city, search.data.guests);
    return Result.ok(
      listed.map(listing => ({
        id: listing.id,
        hostId: listing.hostId,
        title: listing.title,
        city: listing.city,
        capacity: listing.capacity,
        nightlyPrice: listing.nightlyPrice,
        cleaningFee: listing.cleaningFee,
        cancellationPolicy: listing.cancellationPolicy,
        status: listing.status,
      })),
    );
  }
}
