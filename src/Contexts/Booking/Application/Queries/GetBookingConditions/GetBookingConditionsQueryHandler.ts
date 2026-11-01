import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { bookingStandingOf } from '@Contexts/Booking/Application/Access/bookingAccess';
import { BookingConditionsVersionView } from '@Contexts/Booking/Application/ReadModel/BookingConditionsView';

/** The booking whose conditions are asked for, by its id. */
export interface GetBookingConditionsQuery {
  id: string;
}

/**
 * Every version of the conditions a booking was under, oldest first, each with when it began and who brought it in. The
 * traveller who booked it, the host of its listing, a manager of its organisation and a viewer of it read them; for anyone
 * else it does not exist, as the booking does not (docs/adr/0026-the-conditions-as-they-were-accepted.md).
 */
export class GetBookingConditionsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingConditionsQuery,
  IResult<BookingConditionsVersionView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { id }: GetBookingConditionsQuery,
    context: ExecutionContext,
  ): Promise<IResult<BookingConditionsVersionView[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return Result.fail(caller.error);

    const conditions = await this.queries.findConditions(id);
    const who = caller.data.value;
    const standing = conditions && (await bookingStandingOf(this.listings, this.collaborators, conditions, who));
    if (!conditions || !standing) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    }
    return Result.ok(conditions.versions);
  }
}
