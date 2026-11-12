import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';
import { CityRegistrationRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';

export interface GetCityRegistrationQuery {
  city: string;
}

/** A city's registration rule, read by anyone, signed in or not. A city with no rule reads `{ required: false, pattern: null }`. */
export class GetCityRegistrationQueryHandler extends QueryHandler<
  ICityRuleQueries,
  GetCityRegistrationQuery,
  IResult<CityRegistrationRule>
> {
  async execute(query: GetCityRegistrationQuery, _: ExecutionContext): Promise<IResult<CityRegistrationRule>> {
    return Result.ok(await this.queries.registrationOf(query.city));
  }
}
