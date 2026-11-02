import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutAccountView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A host reads their own payout account, and nobody reads another's. A host who has none finds none; a non-host is refused. */
export class GetPayoutAccountQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  void,
  IResult<PayoutAccountView>
> {
  constructor(
    queries: IPayoutAccountQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutAccountView>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const account = await this.queries.ofHost(caller.data.value);
    return account ? Result.ok(account) : Result.fail(new NotFoundException('Payments', 'No payout account'));
  }
}
