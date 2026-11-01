import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IBookingQueries } from '@Contexts/Booking/Application/Ports/IBookingQueries';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';
import { permissionOver } from '@Contexts/Booking/Application/Permissions/permissionOver';
import { BookingConditionsEntry } from '@Contexts/Booking/Application/ReadModel/BookingConditionsEntry';

/**
 * Every version of the conditions a booking was under, oldest first, for the traveller who made it, the host of its listing and
 * a member who may read the listing's bookings, and for nobody else: anyone else is told the booking is not found, as the booking
 * itself is (ADR 7, ADR 28, ADR 29).
 */
export class GetBookingConditionsQueryHandler extends QueryHandler<
  IBookingQueries,
  string,
  IResult<BookingConditionsEntry[]>
> {
  constructor(
    bookings: IBookingQueries,
    private terms: IListingTerms,
    private collaborators: ICollaborators,
  ) {
    super(bookings);
  }

  async execute(bookingId: string, context: ExecutionContext): Promise<IResult<BookingConditionsEntry[]>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const who = caller.data.value;

    const booking = await this.queries.findById(bookingId);
    const listing = booking ? await this.terms.findListing(booking.listingId) : null;
    const permission = await permissionOver(listing, who, this.collaborators);
    if (!booking || (booking.travellerId !== who && booking.hostId !== who && permission === null)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    return Result.ok(await this.queries.conditionsOf(bookingId));
  }
}
