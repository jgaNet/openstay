import { CityTaxReadModel } from '@Contexts/Payments/Application/ReadModel/TouristTaxReadModel';
import { TaxMonth } from '@Contexts/Payments/Domain/Ledger/TaxMonth';

/** The tourist tax a host reads: never an aggregate, and never a stay of another host (feature 38). */
export interface ITouristTaxQueries {
  /**
   * The cities the host collected tourist tax in for the stays whose check-in is in the month, in alphabetical order, with only the
   * cities that collected something. A stay's tax is refunded first, since it is refundable in full (ADR 9), so what a refund returned
   * is not collected.
   */
  collectedFor(hostId: string, month: TaxMonth): Promise<CityTaxReadModel[]>;
}
