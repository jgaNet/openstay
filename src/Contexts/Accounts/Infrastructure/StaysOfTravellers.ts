import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { ITravellerStays, TravellerStay } from '@Contexts/Accounts/Application/Ports/ITravellerStays';

/**
 * Answers Accounts' TravellerStays port from Booking's read model (ADR 144): the traveller's bookings, every status, reduced to what
 * the passport reads. Accounts owns the question; this is the only place Booking's read model is read for it.
 */
export class StaysOfTravellers implements ITravellerStays {
  constructor(private readonly bookings: IBookingQueries) {}

  async staysOf(travellerId: string): Promise<TravellerStay[]> {
    const bookings = await this.bookings.findByTraveller(travellerId);
    return bookings.map(each => ({
      bookingId: each.id,
      listingId: each.listingId,
      hostId: each.hostId,
      status: each.status,
      checkIn: each.checkIn,
      checkOut: each.checkOut,
    }));
  }
}
