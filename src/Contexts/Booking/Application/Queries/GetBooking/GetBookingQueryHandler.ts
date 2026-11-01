import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingQuery = { bookingId: string };

/**
 * A booking as the traveller who made it, or the host of its listing, reads it. Any other caller, and an id that is
 * not there, is the same refusal: the booking is not found.
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  async execute({ bookingId }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const booking = await this.queries.findView(bookingId);
    if (!booking || (booking.travellerId !== by.data.value && booking.hostId !== by.data.value)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }
    return Result.ok(booking);
  }
}
