import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingView, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';

/**
 * A listing's host lists its bookings, the most recently made first. To anyone else the list does not
 * exist; who hosts the listing, its terms say.
 */
export class GetListingBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  { listingId: string },
  IResult<BookingView[]>
> {
  constructor(
    bookings: IBookingQueries,
    private readonly listings: IListingTerms,
  ) {
    super(bookings);
  }

  async execute({ listingId }: { listingId: string }, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const listing = await this.listings.of(listingId);
    if (!listing || listing.hostId !== caller.data.value) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found', { listingId }));
    }
    return Result.ok(await this.queries.bookingsOfListing(listingId));
  }
}
