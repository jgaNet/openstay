import { BookingHistoryView } from '@Contexts/Booking/Application/ReadModel/BookingHistoryView';
import { BookingConditionsView } from '@Contexts/Booking/Application/ReadModel/BookingConditionsView';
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
  /**
   * The requested and confirmed bookings of these listings whose stay shares a night with the range from `from` up to
   * the night before `to`. A request past its time (as of `at`) is expired and is not among them.
   *
   * ORDER — part of the answer: check-in date, then listing id, then booking id. The caller never sorts.
   */
  forHostedListings(listingIds: string[], from: string, to: string, at?: Date): Promise<BookingView[]>;
  /** The history of the booking with this id, oldest first, with its parties; undefined when there is no such booking. */
  findHistory(id: string, at?: Date): Promise<BookingHistoryView | undefined>;
  /** The conditions of the booking with this id, every version oldest first, with its parties; undefined when there is no such booking. */
  findConditions(id: string): Promise<BookingConditionsView | undefined>;
}
