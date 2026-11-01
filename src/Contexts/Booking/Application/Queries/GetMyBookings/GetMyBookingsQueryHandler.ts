import { IResult, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingView, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/** A signed-in traveller lists their bookings, the most recently made first. */
export class GetMyBookingsQueryHandler extends QueryHandler<IBookingQueries, unknown, IResult<BookingView[]>> {
  async execute(_: unknown, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    return Result.ok(await this.queries.bookingsOfTraveller(caller.data.value));
  }
}
