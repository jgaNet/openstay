import { CityTouristTaxRule } from '@Contexts/Pricing/Domain/CityTouristTax/CityTouristTax';
import { ICityTouristTaxes } from '@Contexts/Pricing/Domain/CityTouristTax/Ports/ICityTouristTaxes';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers Pricing's ICityTouristTaxes from Regulations' read model, as the city's rule stands when a quote is given (feature 91, ADR 90). */
export class RegulationsCityTouristTaxes implements ICityTouristTaxes {
  constructor(private readonly queries: ICityRuleQueries) {}

  ruleOf(city: string): Promise<CityTouristTaxRule | null> {
    return this.queries.touristTaxOf(city);
  }
}
