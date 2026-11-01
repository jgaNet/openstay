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
  /**
   * `confirmed`, `requested`, `declined`, `expired` or `cancelled`: a request past its time reads as
   * expired at once.
   */
  status: string;
  /** When a request still waiting is expired; only a waiting request has one. */
  expiresAt?: string;
  /** Who cancelled a cancelled booking (`traveller` or `host`), when, and what is refundable, in cents. */
  cancellation?: { by: string; at: string; refundable: number };
  /** What is owed back of a cancelled booking: its `status` is `owed`, never `refunded`, until payments. */
  refund?: { amount: number; status: string };
}

export interface IBookingQueries {
  /** The booking, or null. */
  findBooking(id: string): Promise<BookingView | null>;
  /** The traveller's bookings, the most recently made first. */
  bookingsOfTraveller(travellerId: string): Promise<BookingView[]>;
  /** The listing's bookings, the most recently made first. */
  bookingsOfListing(listingId: string): Promise<BookingView[]>;
}
