import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutScheduleView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** A host reads how they are paid, and nobody reads another's. A host who chose nothing, or has no account yet, is paid `daily`. */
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
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.hosts.isHost(caller.data.value))) return Result.fail(new NotAHost());

    const schedule = await this.queries.scheduleOfHost(caller.data.value);
    return Result.ok(schedule ?? { schedule: 'daily', weekday: null });
  }
}
