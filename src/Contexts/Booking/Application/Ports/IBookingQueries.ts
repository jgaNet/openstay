import { BookingView } from '@Contexts/Booking/Application/ReadModel/BookingView';

/** What Booking reads of its bookings, answered from committed rows. Read models only, most recent first where listed. */
export interface IBookingQueries {
  /** The booking with this id, or undefined when there is none. */
  findView(id: string): Promise<BookingView | undefined>;
  /** The bookings a traveller made, the most recently made first. */
  forTraveller(travellerId: string): Promise<BookingView[]>;
  /** The bookings of a listing, the most recently made first. */
  forListing(listingId: string): Promise<BookingView[]>;
}
