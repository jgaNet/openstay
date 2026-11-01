import { BookingHistoryEntry } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';
import { BookingReadModel } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/** The bookings as the read side shows them: what a screen needs, never an aggregate. Who may read one is the query's rule. */
export interface IBookingQueries {
  /** The booking with this id, or null when none has it. */
  findById(id: string): Promise<BookingReadModel | null>;

  /** The changes of state of a booking, oldest first, as they were stored; empty when none has that id (ADR 10). */
  historyOf(bookingId: string): Promise<BookingHistoryEntry[]>;

  /** The bookings a traveller made, the most recently made first. */
  findByTraveller(travellerId: string): Promise<BookingReadModel[]>;

  /** The bookings of a listing, the most recently made first. */
  findByListing(listingId: string): Promise<BookingReadModel[]>;
}
