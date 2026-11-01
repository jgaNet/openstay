import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountView } from '@Contexts/Accounts/Application/ReadModel/AccountReadModels';

/** A signed-in person reads their own account, and no one else's. */
export class GetMyAccountQueryHandler extends QueryHandler<IAccountQueries, void, IResult<AccountView>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<AccountView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;

    const account = await this.queries.findView(signedIn.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    return Result.ok(account);
  }
}
