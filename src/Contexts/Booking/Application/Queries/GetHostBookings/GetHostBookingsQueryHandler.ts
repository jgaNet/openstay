import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';
import { NotAHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

/** The range of nights asked for: from `from` up to the night before `to`. */
export interface GetHostBookingsQuery {
  from: string;
  to: string;
}

/**
 * A host lists the requested and confirmed bookings of all the listings they host whose stay shares a night with the
 * range, by check-in date, then listing id, then booking id. An account that is not a host is refused.
 */
export class GetHostBookingsQueryHandler extends QueryHandler<
  IListingTerms,
  GetHostBookingsQuery,
  IResult<BookingView[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly hosts: IHosts,
    private readonly bookings: IBookingQueries,
  ) {
    super(listings);
  }

  async execute({ from, to }: GetHostBookingsQuery, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const range = NightRange.from({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const hosted = await this.queries.hostedBy(caller.data.value);
    return Result.ok(
      await this.bookings.forHostedListings(
        hosted.map(listing => listing.id),
        range.data.from,
        range.data.to,
      ),
    );
  }
}
