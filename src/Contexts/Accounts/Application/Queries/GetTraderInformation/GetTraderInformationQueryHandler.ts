import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { TraderInformationView } from '@Contexts/Accounts/Domain/Account/AccountReadModels';
import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { NotAHost } from '@Contexts/Accounts/Domain/Account/TraderInformationExceptions';

/**
 * A signed-in host reads its own trader information (request 78). It is `NotFound` while the host is private, and `NotAHost` to an
 * account that is not a host: the answer is the host's own, and no one else's.
 */
export class GetTraderInformationQueryHandler extends QueryHandler<
  IAccountQueries,
  void,
  IResult<TraderInformationView>
> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<TraderInformationView>> {
    const signedIn = requireSignedIn(context, 'Accounts');
    if (signedIn.isFailure()) return signedIn;

    const account = await this.queries.findView(signedIn.data.value);
    if (!account) return Result.fail(new NotFoundException('Accounts', 'Account not found'));
    if (!account.roles.includes(AccountRole.HOST)) return Result.fail(new NotAHost());

    const trader = await this.queries.findTraderInformation(account.id);
    if (!trader) return Result.fail(new NotFoundException('Accounts', 'Trader information not found'));

    return Result.ok(trader);
  }
}
