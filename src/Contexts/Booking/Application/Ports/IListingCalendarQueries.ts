/** What Booking's search and calendar read of the nights, answered from the read side. Read models only. */
export interface IListingCalendarQueries {
  /** The nights of this listing blocked from `from` up to the night before `to`, in date order. */
  blockedNights(listingId: string, from: string, to: string): Promise<string[]>;

  /** Those of these listings that have at least one night blocked from `from` up to the night before `to`. */
  listingsWithBlockedNights(listingIds: string[], from: string, to: string): Promise<string[]>;
}
