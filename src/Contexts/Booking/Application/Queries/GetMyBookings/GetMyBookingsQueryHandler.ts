import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/** The bookings the caller made as a traveller, the most recently made first. */
export class GetMyBookingsQueryHandler extends QueryHandler<IBookingQueries, undefined, IResult<BookingView[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    return Result.ok(await this.queries.findByTraveller(by.data.value));
  }
}
