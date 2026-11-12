/** What a host has collected for a city in a month, in cents: the tourist tax of the stays checking in that month, less what was refunded of it. */
export interface CityTouristTax {
  city: string;
  /** The currency of what was collected, ISO 4217: one line per city and currency (ADR 86). */
  currency: string;
  collected: number;
}
