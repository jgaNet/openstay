import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IReceiptQueries } from '@Contexts/Payments/Application/Ports/IReceiptQueries';
import { ReceiptReadModel } from '@Contexts/Payments/Application/ReadModel/ReceiptReadModel';

/** The signed-in traveller's own receipts, the most recent first: a traveller sees only the receipts of the money they paid or were refunded (feature 46). */
export class GetMyReceiptsQueryHandler extends QueryHandler<IReceiptQueries, undefined, IResult<ReceiptReadModel[]>> {
  async execute(_: undefined, context: ExecutionContext): Promise<IResult<ReceiptReadModel[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    return Result.ok(await this.queries.listForPayer(caller.data.value));
  }
}
