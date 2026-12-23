import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

export interface GetCityNightCapQuery {
  city: string;
}

/**
 * A city's night cap, read by an administrator only: anyone else is refused (feature 93, ADR 92). A city with no cap answers `{ nights: null }`.
 */
export class GetCityNightCapQueryHandler extends QueryHandler<
  ICityRuleQueries,
  GetCityNightCapQuery,
  IResult<{ nights: number | null }>
> {
  constructor(
    queries: ICityRuleQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Regulations');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Regulations', "Only an administrator reads a city's night cap"));
    }
    return Result.ok();
  }

  async execute(query: GetCityNightCapQuery, _context: ExecutionContext): Promise<IResult<{ nights: number | null }>> {
    return Result.ok({ nights: await this.queries.nightCapOf(query.city) });
  }
}
