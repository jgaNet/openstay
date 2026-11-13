import { CityTouristTaxRule } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';

/**
 * The tourist tax rule a city has, as an administrator sets it (feature 91, ADR 90). Regulations holds it; Pricing asks in its own words, when
 * a quote is given, and an adapter over Regulations' read model answers. Nothing is kept.
 */
export interface ICityTouristTaxes {
  /** The rule of the city (named as search names it, whatever its case), or `null` while none is set. */
  ruleOf(city: string): Promise<CityTouristTaxRule | null>;
}
