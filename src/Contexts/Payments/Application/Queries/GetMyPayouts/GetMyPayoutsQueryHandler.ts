import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { PayoutView } from '@Contexts/Payments/Application/ReadModel/PayoutView';

/** A signed-in account reads the payouts made to it, the most recent first: a traveller, who is paid nothing, reads none. */
export class GetMyPayoutsQueryHandler extends QueryHandler<IPayoutQueries, void, IResult<PayoutView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<PayoutView[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    return Result.ok(await this.queries.ofHost(caller.data.value));
  }
}
