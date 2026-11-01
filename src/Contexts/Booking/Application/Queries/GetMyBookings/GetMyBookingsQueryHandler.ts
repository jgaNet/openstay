import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/** A signed-in traveller lists the bookings they made, the most recently made first. */
export class GetMyBookingsQueryHandler extends QueryHandler<IBookingQueries, void, IResult<BookingView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    return Result.ok(await this.queries.forTraveller(caller.data.value));
  }
}
