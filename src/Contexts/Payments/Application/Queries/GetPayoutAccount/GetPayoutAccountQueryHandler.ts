import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';

/** The signed-in host's own payout account. Another host's is never read; a host with none is told it is not found. */
export class GetPayoutAccountQueryHandler extends QueryHandler<
  IPayoutAccountQueries,
  undefined,
  IResult<PayoutAccountReadModel>
> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<PayoutAccountReadModel>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const account = await this.queries.findByHost(caller.data.value);
    if (!account) return Result.fail(new NotFoundException('Payments', 'No payout account'));
    return Result.ok(account);
  }
}
