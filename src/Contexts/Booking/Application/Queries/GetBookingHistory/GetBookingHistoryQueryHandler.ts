import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { bookingStandingOf } from '@Contexts/Booking/Application/Access/bookingAccess';
import { BookingStepView } from '@Contexts/Booking/Application/ReadModel/BookingHistoryView';

/** The booking whose history is asked for, by its id. */
export interface GetBookingHistoryQuery {
  id: string;
}

/**
 * Every change of a booking's state, oldest first, with who made it and when. The traveller who made the booking, the host
 * of its listing, a manager of its organisation and a viewer of it read it; for anyone else it does not exist
 * (docs/adr/0009-the-booking-history-and-contact-details.md).
 */
export class GetBookingHistoryQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingHistoryQuery,
  IResult<BookingStepView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute({ id }: GetBookingHistoryQuery, context: ExecutionContext): Promise<IResult<BookingStepView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const history = await this.queries.findHistory(id);
    const who = caller.data.value;
    const standing = history && (await bookingStandingOf(this.listings, this.collaborators, history, who));
    if (!history || !standing) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }
    return Result.ok(history.steps);
  }
}
