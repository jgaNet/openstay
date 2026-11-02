import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetListingBookingsQuery = { listingId: string };

/**
 * The bookings of a listing, the most recently made first, for its host and for the members of its organisation (ADR 27).
 * To anyone else the listing's bookings do not exist, the same as those of a listing that is not there.
 */
export class GetListingBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetListingBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute({ listingId }: GetListingBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.listings.findById(listingId);
    if (!listing) return Result.fail(new NotFoundException('Booking', 'Listing not found'));

    const member = await readsThroughOrganisation(listing.organisationId, by.data.value, this.collaborators);
    if (listing.hostId !== by.data.value && !member) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }
    return Result.ok(await this.queries.findByListing(listingId));
  }
}
