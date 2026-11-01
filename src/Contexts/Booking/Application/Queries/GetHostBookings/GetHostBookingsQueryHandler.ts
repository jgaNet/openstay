import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { BookingReadModel, bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';
import { NotAHost } from '@Contexts/Booking/Domain/Booking/BookingExceptions';
import { NightRange, NightRangeFields } from '@Contexts/Booking/Domain/Calendar/NightRange';

/**
 * The bookings of all the listings a host has whose stay shares a night with the range from `from` up to the night before `to`:
 * requested and confirmed ones only, in the order the port states (ADR 25). Only a host reads them, and each shows as it is at
 * this moment, so a request whose time is up is not listed (ADR 8).
 */
export class GetHostBookingsQueryHandler extends QueryHandler<
  IBookingQueries,
  NightRangeFields,
  IResult<BookingReadModel[]>
> {
  constructor(
    private terms: IListingTerms,
    private hosts: IHosts,
    bookings: IBookingQueries,
  ) {
    super(bookings);
  }

  async execute(range: NightRangeFields, context: ExecutionContext): Promise<IResult<BookingReadModel[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const nights = NightRange.create(range);
    if (nights.isFailure()) return nights;

    const listings = await this.terms.findOfHost(caller.data.value);
    const bookings = await this.queries.findByListingsBetween(
      listings.map(listing => listing.id),
      range.from,
      range.to,
    );
    const at = new Date().toISOString();
    return Result.ok(
      bookings
        .map(booking => bookingShownAt(booking, at))
        .filter(booking => booking.status === 'requested' || booking.status === 'confirmed'),
    );
  }
}
