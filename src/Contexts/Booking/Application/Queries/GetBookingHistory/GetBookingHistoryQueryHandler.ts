import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingHistoryEntry } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingHistoryQuery = { bookingId: string };

/**
 * The history of a booking, oldest first, for the traveller who made it and the host of its listing alone. Any other
 * caller, and an id that is not there, is the same refusal: the booking is not found.
 */
export class GetBookingHistoryQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingHistoryQuery,
  IResult<BookingHistoryEntry[]>
> {
  async execute(
    { bookingId }: GetBookingHistoryQuery,
    context: ExecutionContext,
  ): Promise<IResult<BookingHistoryEntry[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const history = await this.queries.findHistory(bookingId);
    if (!history || (history.travellerId !== by.data.value && history.hostId !== by.data.value)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }
    return Result.ok(history.entries);
  }
}
