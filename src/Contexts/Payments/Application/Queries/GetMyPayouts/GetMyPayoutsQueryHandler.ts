import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutQueries } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A host lists their own payouts, the most recent first; only a host has any, so the payouts of any other caller are refused (ADR 37). */
export class GetMyPayoutsQueryHandler extends QueryHandler<IPayoutQueries, void, IResult<PayoutView[]>> {
  constructor(
    queries: IPayoutQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutView[]>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    return Result.ok(await this.queries.findViewsByHost(hostId.data.value));
  }
}
