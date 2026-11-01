import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountReadModel } from '@Contexts/Accounts/Application/ReadModel/AccountReadModel';

/** The signed-in person's own account: the caller's id is the only one this reads. */
export class GetMyAccountQueryHandler extends QueryHandler<IAccountQueries, undefined, IResult<AccountReadModel>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<AccountReadModel>> {
    const reader = requireSignedIn(context, 'Accounts');
    if (reader.isFailure()) return reader;

    const account = await this.queries.findById(reader.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));

    return Result.ok(account);
  }
}
