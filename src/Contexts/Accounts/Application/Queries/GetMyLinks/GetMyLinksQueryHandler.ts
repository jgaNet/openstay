import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountLinkQueries } from '@Contexts/Accounts/Domain/AccountLink/Ports/IAccountLinkQueries';
import { AccountLinkView } from '@Contexts/Accounts/Domain/AccountLink/AccountLinkReadModels';

/** The links the signed-in account holds, the most recent first: which identities call as it (ADR 103). */
export class GetMyLinksQueryHandler extends QueryHandler<IAccountLinkQueries, void, IResult<AccountLinkView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<AccountLinkView[]>> {
    const by = requireSignedIn(context, 'Accounts');
    if (by.isFailure()) return by;

    return Result.ok(await this.queries.findViewsOf(by.data.value));
  }
}
