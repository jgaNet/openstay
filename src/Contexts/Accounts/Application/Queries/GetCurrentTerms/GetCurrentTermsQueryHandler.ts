import { QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ITermsQueries } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsQueries';
import { TermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';

/** Anyone reads the current version of the terms (request 98). None is published until an administrator publishes one. */
export class GetCurrentTermsQueryHandler extends QueryHandler<ITermsQueries, void, IResult<TermsView>> {
  async execute(_: void): Promise<IResult<TermsView>> {
    const current = await this.queries.findCurrent();
    if (!current) return Result.fail(new NotFoundException('Accounts', 'No terms are published yet'));
    return Result.ok(current);
  }
}
