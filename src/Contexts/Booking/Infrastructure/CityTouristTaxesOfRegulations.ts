import { ICityTouristTaxes } from '@Contexts/Booking/Application/Ports/ICityTouristTaxes';
import { TouristTaxRate } from '@Contexts/Booking/Domain/OutsideStay/TouristTaxToDeclare';
import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';

/** Answers Booking's ICityTouristTaxes from Regulations' read model, as the city's rules stand when the tax to declare is read (the outside-stays storm). */
export class CityTouristTaxesOfRegulations implements ICityTouristTaxes {
  constructor(private readonly rules: ICityRuleQueries) {}

  async ratesOf(city: string): Promise<TouristTaxRate[]> {
    return (await this.rules.touristTaxRulesOf(city)).map(rule =>
      rule.kind === 'per-guest-night'
        ? { kind: 'per-guest-night', amount: rule.amount, from: rule.from }
        : { kind: 'percent', percent: rule.percent, capPerGuestNight: rule.capPerGuestNight, from: rule.from },
    );
  }
}
