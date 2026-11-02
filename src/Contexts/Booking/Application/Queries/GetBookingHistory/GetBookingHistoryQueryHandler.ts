import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { readsThroughOrganisation } from '@Contexts/Booking/Application/ListingCallers';
import { BookingHistoryEntry } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingHistoryQuery = { bookingId: string };

/**
 * The history of a booking, oldest first, for the traveller who made it, the host of its listing, and the members of the
 * listing's organisation (ADR 27). Any other caller, and an id that is not there, is the same refusal: the booking is not found.
 */
export class GetBookingHistoryQueryHandler extends QueryHandler<
  IBookingQueries,
  GetBookingHistoryQuery,
  IResult<BookingHistoryEntry[]>
> {
  constructor(
    queries: IBookingQueries,
    private readonly listings: IListingTerms,
    private readonly collaborators: ICollaborators,
  ) {
    super(queries);
  }

  async execute(
    { bookingId }: GetBookingHistoryQuery,
    context: ExecutionContext,
  ): Promise<IResult<BookingHistoryEntry[]>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const history = await this.queries.findHistory(bookingId);
    const booking = history ? await this.queries.findView(bookingId) : null;
    const listing = booking ? await this.listings.findById(booking.listingId) : null;
    const member = await readsThroughOrganisation(listing?.organisationId ?? null, by.data.value, this.collaborators);
    if (!history || (history.travellerId !== by.data.value && history.hostId !== by.data.value && !member)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }
    return Result.ok(history.entries);
  }
}
