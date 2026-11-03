import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutScheduleReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutScheduleReadModel';
import { PayoutSchedule } from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

/**
 * The signed-in host's own schedule of payouts (feature 47). A host with no payout account yet is paid per booking, the default, so the
 * answer is `daily` and no weekday.
 */
export class GetPayoutScheduleQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  undefined,
  IResult<PayoutScheduleReadModel>
> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<PayoutScheduleReadModel>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const schedule = await this.queries.findScheduleByHost(caller.data.value);
    return Result.ok(schedule ?? { schedule: PayoutSchedule.DAILY, weekday: null });
  }
}
