import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingHistoryEntry, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/**
 * A signed-in account reads a booking's history, the oldest change first (storm booking-history): the
 * traveller who made it and the listing's host; to anyone else the booking does not exist.
 */
export class GetBookingHistoryQueryHandler extends QueryHandler<
  IBookingQueries,
  { id: string },
  IResult<BookingHistoryEntry[]>
> {
  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<BookingHistoryEntry[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const booking = await this.queries.findBooking(id);
    const visible = booking && [booking.travellerId, booking.hostId].includes(caller.data.value);
    if (!visible) return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    return Result.ok(await this.queries.historyOf(id));
  }
}
