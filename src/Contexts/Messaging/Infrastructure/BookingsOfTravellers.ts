import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { ITravellerBookings } from '@Contexts/Messaging/Application/Ports/ITravellerBookings';

/**
 * Answers Messaging's ITravellerBookings from Booking's read model: the traveller's bookings of a listing, whatever their status.
 * Messaging owns the question; this is the only place Booking's read model is read from here.
 */
export class BookingsOfTravellers implements ITravellerBookings {
  constructor(private readonly bookings: IBookingQueries) {}

  async findBookingIds(travellerId: string, listingId: string): Promise<string[]> {
    const views = await this.bookings.findByTraveller(travellerId);
    return views.filter(each => each.listingId === listingId).map(each => each.id);
  }
}
