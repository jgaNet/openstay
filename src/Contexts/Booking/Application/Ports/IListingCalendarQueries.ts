/** What Booking's search, calendar and quotes read of the nights that cannot be booked, from the read side. Read models only. */
export interface IListingCalendarQueries {
  /** The nights of this listing blocked or taken by a booking, from `from` up to the night before `to`, in date order. */
  blockedNights(listingId: string, from: string, to: string): Promise<string[]>;

  /** Those of these listings that have at least one night blocked or taken from `from` up to the night before `to`. */
  listingsWithBlockedNights(listingIds: string[], from: string, to: string): Promise<string[]>;
}
