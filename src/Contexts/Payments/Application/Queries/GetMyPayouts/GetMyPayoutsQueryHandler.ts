import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { MyPayoutsView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutQueries } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/**
 * A host lists their own payouts, the most recent first, with what they owe Akoste and what was deducted of it (ADR 161); only a host has
 * any, so the payouts of any other caller are refused (ADR 37).
 */
export class GetMyPayoutsQueryHandler extends QueryHandler<IPayoutQueries, void, IResult<MyPayoutsView>> {
  constructor(
    queries: IPayoutQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<MyPayoutsView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const items = await this.queries.findViewsByHost(hostId.data.value);
    const debts = await this.queries.findDebtsByHost(hostId.data.value);
    return Result.ok({ items, debts });
  }
}
