import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingReadModel, bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/** The signed-in traveller's own bookings, the most recently made first, as each shows at this moment (ADR 8). */
export class GetMyBookingsQueryHandler extends QueryHandler<IBookingQueries, undefined, IResult<BookingReadModel[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<BookingReadModel[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const at = new Date().toISOString();
    const bookings = await this.queries.findByTraveller(caller.data.value);
    return Result.ok(bookings.map(booking => bookingShownAt(booking, at)));
  }
}
