import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries, MyAccount } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

/** A signed-in person reads their own account, and nobody else's: there is no id to ask for. */
export class GetMyAccountQueryHandler extends QueryHandler<IAccountQueries, void, IResult<MyAccount>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<MyAccount>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return reader;

    const account = await this.queries.findMyAccount(reader.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));
    return Result.ok(account);
  }
}
