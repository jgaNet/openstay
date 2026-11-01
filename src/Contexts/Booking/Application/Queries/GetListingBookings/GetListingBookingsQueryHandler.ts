import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetListingBookingsQuery = { listingId: string };

/**
 * The bookings of a listing, the most recently made first, for its host alone. To anyone else the listing's bookings
 * do not exist, the same as those of a listing that is not there.
 */
export class GetListingBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetListingBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
  ) {
    super(queries);
  }

  async execute({ listingId }: GetListingBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const listing = await this.listings.findById(listingId);
    if (!listing || listing.hostId !== by.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }
    return Result.ok(await this.queries.findByListing(listingId));
  }
}
