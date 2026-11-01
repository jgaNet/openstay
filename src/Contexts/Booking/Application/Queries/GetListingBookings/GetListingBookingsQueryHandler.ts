import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { BookingReadModel, bookingShownAt } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/**
 * The bookings of a listing, the most recently made first, for its host and for nobody else: anyone else is told the
 * listing is not found. Each shows as it is at this moment (ADR 8).
 */
export class GetListingBookingsQueryHandler extends QueryHandler<IBookingQueries, string, IResult<BookingReadModel[]>> {
  constructor(
    private terms: IListingTerms,
    bookings: IBookingQueries,
    private collaborators: ICollaborators,
  ) {
    super(bookings);
  }

  async execute(listingId: string, context: ExecutionContext): Promise<IResult<BookingReadModel[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;

    const listing = await this.terms.findListing(listingId);
    const permission = await permissionOver(listing, caller.data.value, this.collaborators);
    if (!listing || (listing.hostId !== caller.data.value && permission === null)) {
      return Result.fail(new NotFoundException('Booking', 'Listing not found'));
    }

    const at = new Date().toISOString();
    const bookings = await this.queries.findByListing(listingId);
    return Result.ok(bookings.map(booking => bookingShownAt(booking, at)));
  }
}
