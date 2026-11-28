import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { PayoutAccountView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/** A host reads their own payout account, and only a host does: the account of any other caller is refused. */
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
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findViewByHost(hostId.data.value);
    if (!view) return Result.fail(new NotFoundException('Payments', 'The host has no payout account yet'));

    return Result.ok(view);
  }
}
