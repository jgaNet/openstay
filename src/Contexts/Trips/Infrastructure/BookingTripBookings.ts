import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ITripBookings, TripBooking } from '@Contexts/Trips/Application/Ports/ITripBookings';

/**
 * Answers Trips' `ITripBookings` from Booking's read model (whose booking, its dates and status) and Listings' (its title): Trips owns
 * the question; this adapter is the one place it reads them (ADR 175).
 */
export class BookingTripBookings implements ITripBookings {
  constructor(
    private readonly bookings: IBookingQueries,
    private readonly listings: IListingQueries,
  ) {}

  async findBooking(bookingId: string): Promise<TripBooking | null> {
    const booking = await this.bookings.findView(bookingId);
    if (!booking) return null;
    const listing = await this.listings.findView(booking.listingId);
    return {
      bookingId: booking.id,
      travellerId: booking.travellerId,
      listingId: booking.listingId,
      listingTitle: listing?.title ?? null,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
    };
  }

  async findBookings(bookingIds: string[]): Promise<Map<string, TripBooking>> {
    const found = await Promise.all(bookingIds.map(id => this.findBooking(id)));
    return new Map(found.filter((b): b is TripBooking => b !== null).map(b => [b.bookingId, b]));
  }
}
