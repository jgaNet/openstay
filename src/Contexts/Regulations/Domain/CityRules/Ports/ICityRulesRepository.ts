import { IResult } from '@Architecture/Domain';

import { CityRules } from '@Contexts/Regulations/Domain/CityRules/CityRules';

/**
 * The city rules in storage, read as the aggregates they make and saved at the version they were read at (CONC-OPTIMISTIC). A city has one
 * rule; `findByCity` answers nothing for a city that has none.
 */
export interface ICityRulesRepository {
  findByCity(city: string): Promise<CityRules | undefined>;
  save(rules: CityRules): Promise<IResult<undefined>>;
}
