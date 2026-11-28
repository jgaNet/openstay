import { ICityRegistrations, CityRegistrationRead } from '@Contexts/Listings/Application/Ports/ICityRegistrations';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/**
 * Answers a city's registration rule from Regulations' read model (ADR 81). Listings owns the question, when a listing is published;
 * Regulations owns the rule, and this is the only place its read model is read here.
 */
export class RegulationsCityRegistrations implements ICityRegistrations {
  constructor(private readonly rules: ICityRuleQueries) {}

  registrationOf(city: string): Promise<CityRegistrationRead> {
    return this.rules.registrationOf(city);
  }
}
