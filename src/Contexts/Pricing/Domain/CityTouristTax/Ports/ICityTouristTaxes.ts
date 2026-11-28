import { DatedCityTouristTaxRule } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';

/**
 * The tourist tax rules a city has, as an administrator sets them, each from the day it starts (feature 91, ADR 90; feature 92, ADR 91).
 * Regulations holds them; Pricing asks in its own words, when a quote is given, and an adapter over Regulations' read model answers. Nothing
 * is kept.
 */
export interface ICityTouristTaxes {
  /** The rules of the city (named as search names it, whatever its case), in the order of the day each starts on; `[]` while none is set. */
  rulesOf(city: string): Promise<DatedCityTouristTaxRule[]>;
}
