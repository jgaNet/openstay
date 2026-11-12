import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { ITravellerBookings } from '@Contexts/Sustainability/Application/Ports/ITravellerBookings';

/**
 * Answers Sustainability's `ITravellerBookings` from Booking's read model (request 80): Booking states whose booking it is, and the
 * donation is refused for a booking that is not the donor's.
 */
export class BookingTravellerBookings implements ITravellerBookings {
  constructor(private readonly bookings: IBookingQueries) {}

  async isTravellersBooking(bookingId: string, accountId: string): Promise<boolean> {
    const booking = await this.bookings.findView(bookingId);
    return booking !== null && booking.travellerId === accountId;
  }
}
