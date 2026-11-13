import { ICityNightCaps } from '@Contexts/Booking/Application/Ports/ICityNightCaps';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers Booking's ICityNightCaps from Regulations' read model, as the cap stands when a stay is confirmed (feature 93). */
export class CityNightCapsOfRegulations implements ICityNightCaps {
  constructor(private readonly rules: ICityRuleQueries) {}

  findNightCap(city: string): Promise<number | null> {
    return this.rules.nightCapOf(city);
  }
}
