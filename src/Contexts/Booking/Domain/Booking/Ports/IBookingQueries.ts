import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteLine';

/** A booking as a screen reads it; who may read it is the query handlers' rule. */
export interface BookingView {
  id: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  status: string;
}

export interface IBookingQueries {
  /** The booking, or null. */
  findBooking(id: string): Promise<BookingView | null>;
  /** The traveller's bookings, the most recently made first. */
  bookingsOfTraveller(travellerId: string): Promise<BookingView[]>;
  /** The listing's bookings, the most recently made first. */
  bookingsOfListing(listingId: string): Promise<BookingView[]>;
}
