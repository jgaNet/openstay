import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ILedgerQueries } from '@Contexts/Payments/Application/Ports/ILedgerQueries';
import { StatementReadModel } from '@Contexts/Payments/Application/ReadModel/StatementReadModel';
import { StatementRange, StatementRangeFields } from '@Contexts/Payments/Domain/Ledger/StatementRange';

/**
 * The signed-in host's statement over a range of days: every movement of money of their bookings, oldest first, and the balance up to
 * the range's end. A range that is not a real range of days is refused; a host sees only their own lines (feature 35).
 */
export class GetMyStatementQueryHandler extends QueryHandler<
  ILedgerQueries,
  StatementRangeFields,
  IResult<StatementReadModel>
> {
  async execute(range: StatementRangeFields, context: ExecutionContext): Promise<IResult<StatementReadModel>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const days = StatementRange.create(range);
    if (days.isFailure()) return days;

    return Result.ok(await this.queries.statementFor(caller.data.value, days.data));
  }
}
