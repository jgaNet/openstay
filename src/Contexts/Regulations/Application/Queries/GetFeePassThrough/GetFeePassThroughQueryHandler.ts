import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPassThroughQueries } from '@Contexts/Regulations/Domain/PassThroughCountries/Ports/IPassThroughQueries';
import { FeePassThrough } from '@Contexts/Regulations/Domain/PassThroughCountries/ReadModels';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

export type GetFeePassThroughQuery = Record<string, never>;

/** The countries where a card fee may be passed on, read by an administrator only: anyone else is refused (feature 90). */
export class GetFeePassThroughQueryHandler extends QueryHandler<
  IPassThroughQueries,
  GetFeePassThroughQuery,
  IResult<FeePassThrough>
> {
  constructor(
    queries: IPassThroughQueries,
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
        new NotAllowedException('Regulations', 'Only an administrator reads the countries a card fee is passed on in'),
      );
    }
    return Result.ok();
  }

  async execute(_: GetFeePassThroughQuery, _context: ExecutionContext): Promise<IResult<FeePassThrough>> {
    return Result.ok({ countries: await this.queries.countries() });
  }
}
