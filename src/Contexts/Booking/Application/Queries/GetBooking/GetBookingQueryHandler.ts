import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/** The booking asked for, by its id. */
export interface GetBookingQuery {
  id: string;
}

/**
 * The traveller who made a booking and the host of its listing read it. For anyone else it does not exist.
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  async execute({ id }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const view = await this.queries.findView(id);
    const who = caller.data.value;
    if (!view || (view.travellerId !== who && view.hostId !== who)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }
    return Result.ok(view);
  }
}
