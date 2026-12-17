import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/**
 * The bookings the caller made as a traveller, the most recently made first, each with where its stay stands on Akoste's date
 * (`stay`): before its check-in, under way, or over, read from the one clock, so that a reader decides nothing from its own.
 */
export class GetMyBookingsQueryHandler extends QueryHandler<IBookingQueries, undefined, IResult<BookingView[]>> {
  constructor(
    queries: IBookingQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: undefined, context: ExecutionContext): Promise<IResult<BookingView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const today = this.clock().toISOString().slice(0, 10);
    const stayOf = (booking: BookingView): BookingView['stay'] =>
      today < booking.checkIn ? 'upcoming' : today < booking.checkOut ? 'ongoing' : 'past';
    const bookings = await this.queries.findByTraveller(by.data.value);
    return Result.ok(bookings.map(booking => ({ ...booking, stay: stayOf(booking) })));
  }
}
