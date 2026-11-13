import {
  CityRegistrationRule,
  CityTouristTaxRule,
  DatedCityTouristTaxRule,
} from '@Contexts/Regulations/Domain/CityRules/ReadModels';

/**
 * The read side of the city rules, for the other contexts that ask (ADR 81, ADR 90, ADR 91) and for the public read of a city's rule. `registrationOf`
 * never answers nothing: a city with no rule reads `{ required: false, pattern: null }`. `touristTaxRulesOf` answers the city's rules in the order of
 * the day each starts, `[]` for a city with none; `touristTaxOn` answers the rule in force on a day, `null` when none is. The city is named as the
 * route names it; the answer is the same whatever its case.
 */
export interface ICityRuleQueries {
  registrationOf(city: string): Promise<CityRegistrationRule>;
  touristTaxRulesOf(city: string): Promise<DatedCityTouristTaxRule[]>;
  touristTaxOn(city: string, day: string): Promise<CityTouristTaxRule | null>;
  /** The most nights a listing in the city may be let in a calendar year (feature 93, ADR 92); `null` when the city has no cap. */
  nightCapOf(city: string): Promise<number | null>;
}
