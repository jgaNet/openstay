/** The tourist tax a host collected in one city over a month, in cents: what the stays of the month collected, not refunded (feature 38). */
export interface CityTaxReadModel {
  city: string;
  collected: number;
}
