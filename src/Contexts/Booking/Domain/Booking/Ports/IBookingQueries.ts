import { BookingHistoryView, BookingView } from '@Contexts/Booking/Domain/Booking/BookingReadModels';

/** The bookings as read models, for the screens. Never an aggregate. Each list is the most recently made first. */
export interface IBookingQueries {
  /** The booking with this id, or null when there is none. Who may read it is the query's to decide. */
  findView(id: string): Promise<BookingView | null>;
  /** The history of the booking with this id, oldest first, or null when there is none. */
  findHistory(id: string): Promise<BookingHistoryView | null>;
  findByTraveller(travellerId: string): Promise<BookingView[]>;
  findByListing(listingId: string): Promise<BookingView[]>;
}
