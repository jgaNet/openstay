/** What a host has collected for a city in a month, in cents: the tourist tax of the stays checking in that month, less what was refunded of it. */
export interface CityTouristTax {
  city: string;
  collected: number;
}
