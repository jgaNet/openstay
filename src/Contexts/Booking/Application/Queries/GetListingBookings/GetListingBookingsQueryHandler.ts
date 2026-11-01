import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { requireReaderOf } from '@Contexts/Booking/Application/Access/listingAccess';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/** The listing asked for, by its id. */
export interface GetListingBookingsQuery {
  listingId: string;
}

/**
 * The host of a listing, a manager of its organisation and a viewer of it list its bookings, the most recently made first.
 * A listing the caller does not see does not exist for them; one they see without any of those standings is refused as not
 * theirs.
 */
export class GetListingBookingsQueryHandler extends QueryHandler<
  IListingTerms,
  GetListingBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly bookings: IBookingQueries,
    private readonly collaborators: ICollaborators,
  ) {
    super(listings);
  }

  async execute({ listingId }: GetListingBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const reader = await requireReaderOf(this.queries, this.collaborators, listingId, caller.data.value);
    if (reader.isFailure()) return Result.fail(reader.error);

    return Result.ok(await this.bookings.forListing(listingId));
  }
}
