import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingReadModel, bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/**
 * A booking for the traveller who made it and the host of its listing, and for nobody else: anyone else is told it is not
 * found (ADR 7). It shows as it is at this moment: a request whose time is up reads as expired (ADR 8).
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, string, IResult<BookingReadModel>> {
  async execute(bookingId: string, context: ExecutionContext): Promise<IResult<BookingReadModel>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.queries.findById(bookingId);
    if (!booking || (booking.travellerId !== who && booking.hostId !== who)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }
    return Result.ok(bookingShownAt(booking, new Date().toISOString()));
  }
}
