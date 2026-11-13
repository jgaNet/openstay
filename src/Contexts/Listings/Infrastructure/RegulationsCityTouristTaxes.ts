import { CityTouristTaxRead, ICityTouristTaxes } from '@Contexts/Listings/Application/Ports/ICityTouristTaxes';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers a city's tourist tax rule in force on a day from Regulations' read model (feature 91, ADR 90; feature 92, ADR 91): Listings shows it. */
export class RegulationsCityTouristTaxes implements ICityTouristTaxes {
  constructor(private readonly rules: ICityRuleQueries) {}

  ruleOn(city: string, day: string): Promise<CityTouristTaxRead | null> {
    return this.rules.touristTaxOn(city, day);
  }
}
