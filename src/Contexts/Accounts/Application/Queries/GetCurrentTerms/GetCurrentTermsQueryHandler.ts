import { QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITermsQueries } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsQueries';
import { CurrentTermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';

/**
 * Anyone reads the version of the terms in force now, on the one clock, and the next one announced, if any (request 98, terms article
 * 4.2). None is in force until an administrator publishes one and it takes effect.
 */
export class GetCurrentTermsQueryHandler extends QueryHandler<ITermsQueries, void, IResult<CurrentTermsView>> {
  constructor(
    queries: ITermsQueries,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(_: void): Promise<IResult<CurrentTermsView>> {
    const now = this.clock();
    const inForce = await this.queries.findInForce(now);
    if (!inForce) return Result.fail(new NotFoundException('Accounts', 'No terms are in force yet'));
    return Result.ok({ ...inForce, upcoming: await this.queries.findUpcoming(now) });
  }
}
