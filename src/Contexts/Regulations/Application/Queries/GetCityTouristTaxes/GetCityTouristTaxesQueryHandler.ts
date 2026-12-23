import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ICityRuleQueries } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRuleQueries';
import { DatedCityTouristTaxRule } from '@Contexts/Regulations/Domain/CityRules/ReadModels';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

export interface GetCityTouristTaxesQuery {
  city: string;
}

/**
 * A city's tourist tax rules, in the order of the day each starts on, read by an administrator only: anyone else is refused (feature 92,
 * ADR 91). A city with none answers `[]`.
 */
export class GetCityTouristTaxesQueryHandler extends QueryHandler<
  ICityRuleQueries,
  GetCityTouristTaxesQuery,
  IResult<DatedCityTouristTaxRule[]>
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
      return Result.fail(
        new NotAllowedException('Regulations', "Only an administrator reads a city's tourist tax rules"),
      );
    }
    return Result.ok();
  }

  async execute(
    query: GetCityTouristTaxesQuery,
    _context: ExecutionContext,
  ): Promise<IResult<DatedCityTouristTaxRule[]>> {
    return Result.ok(await this.queries.touristTaxRulesOf(query.city));
  }
}
