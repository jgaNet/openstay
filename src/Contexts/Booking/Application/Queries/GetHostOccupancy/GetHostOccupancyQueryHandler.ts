import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { HostOccupancy } from '@Contexts/Booking/Application/ReadModel/HostOccupancy';
import { NotAHost } from '@Contexts/Booking/Domain/ListingCalendar/CalendarExceptions';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';

/** The range of nights asked for: from `from` up to the night before `to`. */
export interface GetHostOccupancyQuery {
  from: string;
  to: string;
}

/**
 * A host reads the occupancy of each listing they host, whatever its state, in the order of the listings' ids: the
 * nights it could be booked, the ones confirmed bookings take, and the second as a whole percentage of the first,
 * rounded down (0 when the first is 0). An account that is not a host is refused.
 */
export class GetHostOccupancyQueryHandler extends QueryHandler<
  IListingTerms,
  GetHostOccupancyQuery,
  IResult<HostOccupancy[]>
> {
  constructor(
    listings: IListingTerms,
    private readonly hosts: IHosts,
    private readonly calendars: IListingCalendarQueries,
  ) {
    super(listings);
  }

  async execute({ from, to }: GetHostOccupancyQuery, context: ExecutionContext): Promise<IResult<HostOccupancy[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const range = NightRange.from({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    const hosted = await this.queries.hostedBy(caller.data.value);
    const nights = await this.calendars.occupancyOf(
      hosted.map(listing => listing.id),
      range.data.from,
      range.data.to,
    );
    return Result.ok(
      nights.map(({ listingId, availableNights, bookedNights }) => ({
        listingId,
        availableNights,
        bookedNights,
        occupancy: availableNights === 0 ? 0 : Math.floor((bookedNights * 100) / availableNights),
      })),
    );
  }
}
