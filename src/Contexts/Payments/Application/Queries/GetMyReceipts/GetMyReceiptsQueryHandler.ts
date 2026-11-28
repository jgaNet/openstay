import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ReceiptView } from '@Contexts/Payments/Domain/Receipt/ReceiptReadModels';
import { IReceiptQueries } from '@Contexts/Payments/Domain/Receipt/Ports/IReceiptQueries';

/** A signed-in account lists its own receipts, the most recent first: the receipts of the payments and refunds it made (feature 46). */
export class GetMyReceiptsQueryHandler extends QueryHandler<IReceiptQueries, void, IResult<ReceiptView[]>> {
  async execute(_: void, context: ExecutionContext): Promise<IResult<ReceiptView[]>> {
    const travellerId = requireSignedIn(context, 'Payments');
    if (travellerId.isFailure()) return travellerId;

    return Result.ok(await this.queries.findViewsByTraveller(travellerId.data.value));
  }
}
