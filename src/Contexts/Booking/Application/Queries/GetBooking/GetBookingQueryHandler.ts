import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CONTACT_SHOWN_IN } from '@Contexts/Booking/Domain/Booking/Booking';
import { BookingView, IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IContactDetails } from '@Contexts/Booking/Domain/Booking/Ports/IContactDetails';

/**
 * A signed-in account reads a booking: the traveller who made it and the listing's host; to anyone else
 * it does not exist. Once the booking was confirmed, each reads the other's email, asked of Accounts
 * through ContactDetails when the booking is read (storm booking-history); before that, `contact` is null.
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, { id: string }, IResult<BookingView>> {
  constructor(
    queries: IBookingQueries,
    private readonly contacts: IContactDetails,
  ) {
    super(queries);
  }

  async execute({ id }: { id: string }, context: ExecutionContext): Promise<IResult<BookingView>> {
    const caller = requireSignedIn(context, 'Booking');
    if (caller.isFailure()) return caller;
    const booking = await this.queries.findBooking(id);
    const visible = booking && [booking.travellerId, booking.hostId].includes(caller.data.value);
    if (!visible) return Result.fail(new NotFoundException('Booking', 'Booking not found', { id }));
    if (!CONTACT_SHOWN_IN.includes(booking.status)) return Result.ok({ ...booking, contact: null });
    const other = caller.data.value === booking.travellerId ? booking.hostId : booking.travellerId;
    const email = await this.contacts.emailOf(other);
    return Result.ok({ ...booking, contact: email ? { email } : null });
  }
}
