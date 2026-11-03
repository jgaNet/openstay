import { CityTouristTax } from '@Contexts/Payments/Domain/TouristTax/TouristTaxReadModels';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

/** A host's tourist tax, as a read model. Never an aggregate: the ledger has none (ADR 42). */
export interface ITouristTaxQueries {
  /**
   * What the host collected for each city in the month, by check-in, the cities in alphabetical order, only those with something
   * collected: a city whose tax was all refunded is not in the answer.
   */
  collectedByCity(hostId: string, month: TouristTaxMonth): Promise<CityTouristTax[]>;
}
