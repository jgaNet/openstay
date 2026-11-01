import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingView, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/** A signed-in account reads a booking: the traveller who made it and the listing's host; to anyone else it does not exist. */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, { id: string }, IResult<BookingView>> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<BookingView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const booking = await this.queries.findBooking(id);
    const visible = booking && [booking.travellerId, booking.hostId].includes(caller.data.value);
    if (!visible) return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    return Result.ok(booking);
  }
}
