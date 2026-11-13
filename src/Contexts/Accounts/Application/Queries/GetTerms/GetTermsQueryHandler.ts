import { QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ITermsQueries } from '@Contexts/Accounts/Domain/Terms/Ports/ITermsQueries';
import { TermsView } from '@Contexts/Accounts/Domain/Terms/TermsReadModels';

/** Anyone reads a version of the terms by its name (request 98). */
export class GetTermsQueryHandler extends QueryHandler<ITermsQueries, { version: string }, IResult<TermsView>> {
  async execute({ version }: { version: string }): Promise<IResult<TermsView>> {
    const terms = await this.queries.findByVersion(version);
    if (!terms) return Result.fail(new NotFoundException('Accounts', 'Terms not found'));
    return Result.ok(terms);
  }
}
