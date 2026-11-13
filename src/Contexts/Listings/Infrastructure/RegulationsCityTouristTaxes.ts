import { CityTouristTaxRead, ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers a city's tourist tax rule from Regulations' read model (feature 91, ADR 90): Listings shows it, and Regulations owns it. */
export class RegulationsCityTouristTaxes implements ICityTouristTaxes {
  constructor(private readonly rules: ICityRuleQueries) {}

  ruleOf(city: string): Promise<CityTouristTaxRead | null> {
    return this.rules.touristTaxOf(city);
  }
}
