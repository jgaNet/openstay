import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IContactDetails } from '@Contexts/Booking/Application/Ports/IContactDetails';
import { BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

export type GetBookingQuery = { bookingId: string };

/**
 * A booking as the traveller who made it, or the host of its listing, reads it. Any other caller, and an id that is
 * not there, is the same refusal: the booking is not found. Once the booking is confirmed (and still once it is cancelled,
 * which only a confirmed booking can be), each party reads the other's email as `contact`; before that, or when it was
 * declined or expired, there is none.
 */
export class GetBookingQueryHandler extends QueryHandler<IBookingQueries, GetBookingQuery, IResult<BookingView>> {
  constructor(
    queries: IBookingQueries,
    private readonly contacts: IContactDetails,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetBookingQuery, context: ExecutionContext): Promise<IResult<BookingView>> {
    const by = requireSignedIn(context, 'Booking');
    if (by.isFailure()) return Result.fail(by.error);

    const booking = await this.queries.findView(bookingId);
    if (!booking || (booking.travellerId !== by.data.value && booking.hostId !== by.data.value)) {
      return Result.fail(new NotFoundException('Booking', 'Booking not found'));
    }

    if (booking.status === 'confirmed' || booking.status === 'cancelled') {
      const other = booking.travellerId === by.data.value ? booking.hostId : booking.travellerId;
      const email = await this.contacts.emailOf(other);
      if (email !== null) return Result.ok({ ...booking, contact: { email } });
    }
    return Result.ok(booking);
  }
}
