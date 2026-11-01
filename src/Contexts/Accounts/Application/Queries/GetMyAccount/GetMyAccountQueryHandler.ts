import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountView';

/** A signed-in person reads their own account, and nobody else's: the caller's id is the only one looked up. */
export class GetMyAccountQueryHandler extends QueryHandler<IAccountQueries, void, IResult<AccountView>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<AccountView>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return reader;

    const view = await this.queries.findView(reader.data.value);
    if (!view) {
      return Result.fail(new NotFoundException('Accounts', 'Account not found', { id: reader.data.value }));
    }
    return Result.ok(view);
  }
}
