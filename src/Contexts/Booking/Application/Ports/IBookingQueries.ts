import { BookingHistoryEntry } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';
import { BookingConditionsEntry } from '@Contexts/Booking/Application/ReadModel/BookingConditionsEntry';
import { BookingReadModel } from '@Contexts/Booking/Application/ReadModel/BookingReadModel';

/** The bookings as the read side shows them: what a screen needs, never an aggregate. Who may read one is the query's rule. */
export interface IBookingQueries {
  /** The booking with this id, or null when none has it. */
  findById(id: string): Promise<BookingReadModel | null>;

  /** The changes of state of a booking, oldest first, as they were stored; empty when none has that id (ADR 10). */
  historyOf(bookingId: string): Promise<BookingHistoryEntry[]>;

  /** The versions of conditions a booking was under, oldest first, as they were stored; empty when none has that id (ADR 29). */
  conditionsOf(bookingId: string): Promise<BookingConditionsEntry[]>;

  /** The bookings a traveller made, the most recently made first. */
  findByTraveller(travellerId: string): Promise<BookingReadModel[]>;

  /** The bookings a host is the host of, on any of their listings, the most recently made first. */
  findByHost(hostId: string): Promise<BookingReadModel[]>;

  /** The bookings of a listing, the most recently made first. */
  findByListing(listingId: string): Promise<BookingReadModel[]>;

  /**
   * The bookings of these listings whose stay shares a night with the range from `from` up to the night before `to`, stored as
   * requested or confirmed, in this order: check-in date, then listing id, then booking id (ADR 25). None when no listing is
   * given. Whether a request has run out of time is the query's to read, not the port's: each is given as stored.
   */
  findByListingsBetween(listingIds: string[], from: string, to: string): Promise<BookingReadModel[]>;
}
