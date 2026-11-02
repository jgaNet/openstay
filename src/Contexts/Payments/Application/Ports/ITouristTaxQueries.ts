import type { CityTouristTaxView } from '@Contexts/Payments/Application/ReadModel/TouristTaxView';

/** What Payments reads of the tourist tax ledger, answered from committed lines. Read models only. */
export interface ITouristTaxQueries {
  /**
   * The tax a host collected, per city, for the bookings whose check-in falls from `from` up to the day before `to` (both YYYY-MM-DD).
   * Only the cities with something collected are answered, in alphabetical order.
   */
  collectedOf(hostId: string, month: { from: string; to: string }): Promise<CityTouristTaxView[]>;
}
