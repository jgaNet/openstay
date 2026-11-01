/** The calendars as the read side shows them: which nights are unavailable, never an aggregate. */
export interface ICalendarQueries {
  /**
   * The nights of the listing from `from` up to the night before `to` that cannot be booked, in date order: those its host
   * blocked, and those a booking took (ADR 5 and ADR 7).
   */
  unavailableBetween(listingId: string, from: string, to: string, at: string): Promise<string[]>;
}
