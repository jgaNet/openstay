import { BookingHistoryView } from '@Contexts/Booking/Application/ReadModel/BookingHistoryView';
import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/**
 * What Booking reads of its bookings, answered from committed rows. Read models only, most recent first where listed.
 * Each status is read as of `at`, the present unless it is given: a request past its time reads as expired.
 */
export interface IBookingQueries {
  /** The booking with this id, or undefined when there is none. */
  findView(id: string, at?: Date): Promise<BookingView | undefined>;
  /** The bookings a traveller made, the most recently made first. */
  forTraveller(travellerId: string, at?: Date): Promise<BookingView[]>;
  /** The bookings of a listing, the most recently made first. */
  forListing(listingId: string, at?: Date): Promise<BookingView[]>;
  /** The history of the booking with this id, oldest first, with its parties; undefined when there is no such booking. */
  findHistory(id: string, at?: Date): Promise<BookingHistoryView | undefined>;
}
