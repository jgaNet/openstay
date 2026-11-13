import { DatedCityTouristTaxRule } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';
import { ICityTouristTaxes } from '@Contexts/Pricing/Domain/CityTouristTax/Ports/ICityTouristTaxes';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers Pricing's ICityTouristTaxes from Regulations' read model, as the city's rules stand when a quote is given (feature 91, ADR 90; feature 92). */
export class RegulationsCityTouristTaxes implements ICityTouristTaxes {
  constructor(private readonly queries: ICityRuleQueries) {}

  rulesOf(city: string): Promise<DatedCityTouristTaxRule[]> {
    return this.queries.touristTaxRulesOf(city);
  }
}
