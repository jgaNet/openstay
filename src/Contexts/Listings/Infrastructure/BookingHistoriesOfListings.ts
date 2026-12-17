import {
  IListingBookingHistories,
  ListingBookingStory,
} from '@Contexts/Listings/Application/Ports/IListingBookingHistories';
import { IBookingQueries } from '@Contexts/Booking/Domain/Booking/Ports/IBookingQueries';

/**
 * Answers Listings' IListingBookingHistories from Booking's read models: each booking of the listing, with the history Booking
 * keeps of its states (ADR 167). Booking owns the bookings; this reads them and changes nothing.
 */
export class BookingHistoriesOfListings implements IListingBookingHistories {
  constructor(private readonly bookings: IBookingQueries) {}

  async ofListing(listingId: string): Promise<ListingBookingStory[]> {
    const stories: ListingBookingStory[] = [];
    for (const booking of await this.bookings.findByListing(listingId)) {
      const history = await this.bookings.findHistory(booking.id);
      stories.push({
        bookingId: booking.id,
        travellerId: booking.travellerId,
        hostId: history?.hostId ?? '',
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        madeAt: booking.madeAt,
        changes: (history?.entries ?? []).map(entry => ({ status: entry.status, by: entry.by, at: entry.at })),
      });
    }
    return stories;
  }
}
