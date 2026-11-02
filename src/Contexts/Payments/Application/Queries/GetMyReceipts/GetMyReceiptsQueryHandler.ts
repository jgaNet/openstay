import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IReceiptQueries } from '@Contexts/Payments/Application/Ports/IReceiptQueries';
import { ReceiptView } from '@Contexts/Payments/Application/ReadModel/ReceiptView';

/** A signed-in account reads the receipts of its own money movements, the most recent first: the payments it made and the refunds it got. */
export class GetMyReceiptsQueryHandler extends QueryHandler<IReceiptQueries, void, IResult<ReceiptView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<ReceiptView[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    return Result.ok(await this.queries.ofTraveller(caller.data.value));
  }
}
