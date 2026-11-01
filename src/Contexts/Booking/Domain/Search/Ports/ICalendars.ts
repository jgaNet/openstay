/** The calendars of the listings, as a search reads them. */
export interface ICalendars {
  /**
   * Of these listings, the ones that can give every one of these nights (none blocked by its host, held
   * by a request or taken by a booking), in the order they were given. Nights are `YYYY-MM-DD`.
   */
  canGiveEvery(listingIds: string[], nights: string[]): Promise<string[]>;
}
