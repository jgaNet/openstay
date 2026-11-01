import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { requireHostOf } from '@Contexts/Booking/Application/Commands/requireHostOf';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/** The listing asked for, by its id. */
export interface GetListingBookingsQuery {
  listingId: string;
}

/**
 * The host of a listing lists its bookings, the most recently made first. A listing the caller does not see does not
 * exist for them; one they see but do not host is refused as not theirs.
 */
export class GetListingBookingsQueryHandler extends QueryHandler<
  IListingTerms,
  GetListingBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly bookings: IBookingQueries,
  ) {
    super(listings);
  }

  async execute({ listingId }: GetListingBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const host = await requireHostOf(this.queries, listingId, caller.data.value);
    if (host.isFailure()) return Result.fail(host.error);

    return Result.ok(await this.bookings.forListing(listingId));
  }
}
