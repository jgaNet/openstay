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
  /**
   * The other party's email, to the traveller the host's and to the host the traveller's, once the
   * booking was confirmed (storm booking-history); absent before, and on a request declined or expired.
   */
  contact?: { email: string } | null;
}

/** One change of a booking's state as its history reads it: `by` is an account id, or null when nobody acted. */
export interface BookingHistoryEntry {
  status: string;
  by: string | null;
  at: string;
}

export interface IBookingQueries {
  /** The booking, or null. */
  findBooking(id: string): Promise<BookingView | null>;
  /** The traveller's bookings, the most recently made first. */
  bookingsOfTraveller(travellerId: string): Promise<BookingView[]>;
  /** The listing's bookings, the most recently made first. */
  bookingsOfListing(listingId: string): Promise<BookingView[]>;
  /**
   * The changes of the booking's state, the oldest first; a request past its time that nobody wrote down
   * as expired yet ends with `expired`, by nobody, at its time. Empty when there is no such booking.
   */
  historyOf(bookingId: string): Promise<BookingHistoryEntry[]>;
}
