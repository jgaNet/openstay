/**
 * The most nights a city lets a listing be booked for in a calendar year, as an administrator sets it (feature 93). Regulations holds
 * it; Booking asks in its own words, inside the listing's calendar transaction, when a stay is confirmed. An adapter over Regulations'
 * read model answers. Nothing is kept.
 */
export interface ICityNightCaps {
  /** The cap of the city, named as search names it, whatever its case; `null` while no cap is set, or once it is lifted. */
  findNightCap(city: string): Promise<number | null>;
}
