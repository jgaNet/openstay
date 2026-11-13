import { CityRegistrationRule, CityTouristTaxRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';

/**
 * The read side of the city rules, for the other contexts that ask (ADR 81, ADR 90) and for the public read of a city's rule. `registrationOf`
 * never answers nothing: a city with no rule reads `{ required: false, pattern: null }`. `touristTaxOf` answers `null` for a city with no tourist
 * tax rule. The city is named as the route names it; the answer is the same whatever its case.
 */
export interface ICityRuleQueries {
  registrationOf(city: string): Promise<CityRegistrationRule>;
  touristTaxOf(city: string): Promise<CityTouristTaxRule | null>;
}
