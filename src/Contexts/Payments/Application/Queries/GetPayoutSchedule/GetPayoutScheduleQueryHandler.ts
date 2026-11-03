import { QueryHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import {
  DEFAULT_PAYOUT_SCHEDULE,
  PayoutScheduleView,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';
import { IPayoutAccountQueries } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountQueries';

/**
 * A host reads how they are paid. A host with no payout account yet is paid per booking, the default (ADR 49); only a host has a schedule,
 * so the schedule of any other caller is refused.
 */
export class GetPayoutScheduleQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  void,
  IResult<PayoutScheduleView>
> {
  constructor(
    queries: IPayoutAccountQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutScheduleView>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return hostId;

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const view = await this.queries.findScheduleByHost(hostId.data.value);
    return Result.ok(view ?? { ...DEFAULT_PAYOUT_SCHEDULE });
  }
}
