import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { BookingHistoryEntry, historyShownAt } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';

/**
 * A booking's history, oldest first, for the traveller who made it and the host of its listing, and for nobody else: anyone else
 * is told the booking is not found, as the booking itself is (ADR 7, ADR 10).
 */
export class GetBookingHistoryQueryHandler extends QueryHandler<
  IBookingQueries,
  string,
  IResult<BookingHistoryEntry[]>
> {
  constructor(
    bookings: IBookingQueries,
    private terms: IListingTerms,
    private collaborators: ICollaborators,
  ) {
    super(bookings);
  }

  async execute(bookingId: string, context: ExecutionContext): Promise<IResult<BookingHistoryEntry[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.queries.findById(bookingId);
    const listing = booking ? await this.terms.findListing(booking.listingId) : null;
    const permission = await permissionOver(listing, who, this.collaborators);
    if (!booking || (booking.travellerId !== who && booking.hostId !== who && permission === null)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    const history = await this.queries.historyOf(bookingId);
    return Result.ok(historyShownAt(history, booking, new Date().toISOString()));
  }
}
