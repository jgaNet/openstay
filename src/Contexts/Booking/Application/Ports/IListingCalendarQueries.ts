/**
 * What Booking's search, calendar and quotes read of the nights that cannot be booked, from the read side. Read models
 * only. A night held by a request is unavailable until its hold ends, and free at once after: `at` is the moment asked
 * about, the present unless it is given.
 */
export interface IListingCalendarQueries {
  /**
   * The nights of this listing blocked or taken by a booking or a hold, from `from` up to the night before `to`, in date
   * order. Given `by`, the holds that traveller holds are not among them: they are theirs to quote and book.
   */
  blockedNights(listingId: string, from: string, to: string, at?: Date, by?: string): Promise<string[]>;

  /** Those of these listings that have at least one night blocked or taken from `from` up to the night before `to`. */
  listingsWithBlockedNights(listingIds: string[], from: string, to: string, at?: Date): Promise<string[]>;

  /**
   * For each of these listings, in the order given: the nights of the range from `from` up to the night before `to` that
   * its host has not blocked (the nights it could be booked), and how many of those a confirmed booking takes. Requests
   * and holds take none: they are not yet a stay.
   */
  occupancyOf(listingIds: string[], from: string, to: string): Promise<NightsOccupied[]>;
}

/** The nights a listing could be booked over a range, and the ones among them that confirmed bookings take. */
export interface NightsOccupied {
  listingId: string;
  availableNights: number;
  bookedNights: number;
}
