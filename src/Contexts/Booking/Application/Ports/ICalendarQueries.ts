/** The calendars as the read side shows them: which nights are blocked, never an aggregate. */
export interface ICalendarQueries {
  /** The nights of the listing from `from` up to the night before `to` that are blocked, in date order. */
  blockedBetween(listingId: string, from: string, to: string): Promise<string[]>;
}
