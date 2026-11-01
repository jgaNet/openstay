/** The calendars as the read side shows them: which nights are unavailable, never an aggregate. */
export interface ICalendarQueries {
  /**
   * The nights of the listing from `from` up to the night before `to` that cannot be booked, in date order: those its host
   * blocked, and those a booking took (ADR 5 and ADR 7).
   */
  unavailableBetween(listingId: string, from: string, to: string, at: string): Promise<string[]>;

  /**
   * How many of the nights of the listing from `from` up to the night before `to` its host blocked, and how many confirmed
   * bookings take. A confirmed booking's nights have no end; a request's hold and a traveller's hold are not confirmed, so they
   * are not counted (ADR 7, ADR 8, ADR 25). A blocked night is never taken, so the two counts do not overlap.
   */
  nightCountsBetween(listingId: string, from: string, to: string): Promise<NightCounts>;
}

/** The nights of a range a listing's host blocked, and the nights confirmed bookings take (ADR 25). */
export interface NightCounts {
  blocked: number;
  confirmed: number;
}
