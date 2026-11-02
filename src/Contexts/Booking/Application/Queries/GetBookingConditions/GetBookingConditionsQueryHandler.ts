import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { ConditionsVersionView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingConditionsQuery = { bookingId: string };

/**
 * Every version of a booking's conditions, oldest first, for the traveller who made it, the host of its listing, and the
 * members of the listing's organisation (ADR 27, ADR 28). Any other caller, and an id that is not there, is the same
 * refusal: the booking is not found.
 */
export class GetBookingConditionsQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingConditionsQuery,
  IResult<ConditionsVersionView[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetBookingConditionsQuery,
    context: ExecutionContext,
  ): Promise<IResult<ConditionsVersionView[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const conditions = await this.queries.findConditions(bookingId);
    const listing = conditions ? await this.listings.findById(conditions.listingId) : null;
    const member = await readsThroughOrganisation(listing?.organisationId ?? null, by.data.value, this.collaborators);
    if (!conditions || (conditions.travellerId !== by.data.value && conditions.hostId !== by.data.value && !member)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }
    return Result.ok(conditions.versions);
  }
}
