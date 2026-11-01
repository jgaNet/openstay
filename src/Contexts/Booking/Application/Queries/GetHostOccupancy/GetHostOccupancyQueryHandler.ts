import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICalendarQueries } from '@Contexts/Booking/Application/Ports/ICalendarQueries';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { OccupancyReadModel } from '@Contexts/Booking/Application/ReadModel/Occupancy';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { NightRange, NightRangeFields } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * The occupancy of each listing a host has, whatever its state, over the range from `from` up to the night before `to`, in the
 * order of the port, which is id order (ADR 25). The bookable nights are those the host did not block; the booked nights are
 * those confirmed bookings take; the occupancy is the booked share of the bookable nights, rounded down, and 0 when none are
 * bookable. Only a host reads it.
 */
export class GetHostOccupancyQueryHandler extends QueryHandler<
  ICalendarQueries,
  NightRangeFields,
  IResult<OccupancyReadModel[]>
> {
  constructor(
    private terms: IListingTerms,
    private hosts: IHosts,
    calendars: ICalendarQueries,
  ) {
    super(calendars);
  }

  async execute(range: NightRangeFields, context: ExecutionContext): Promise<IResult<OccupancyReadModel[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const nights = NightRange.create(range);
    if (nights.isFailure()) return nights;

    const total = nights.data.nights().length;
    const listings = await this.terms.findOfHost(caller.data.value);
    return Result.ok(
      await Promise.all(
        listings.map(async ({ id }) => {
          const counts = await this.queries.nightCountsBetween(id, range.from, range.to);
          const availableNights = total - counts.blocked;
          const bookedNights = counts.confirmed;
          const occupancy = availableNights === 0 ? 0 : Math.floor((bookedNights * 100) / availableNights);
          return { listingId: id, availableNights, bookedNights, occupancy };
        }),
      ),
    );
  }
}
