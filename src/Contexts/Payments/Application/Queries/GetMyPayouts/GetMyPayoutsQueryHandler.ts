import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { PayoutReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutReadModel';

/** The signed-in host's own payouts, the most recent first: a host sees only what was paid to them. */
export class GetMyPayoutsQueryHandler extends QueryHandler<IPayoutQueries, undefined, IResult<PayoutReadModel[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<PayoutReadModel[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.listForHost(caller.data.value));
  }
}
