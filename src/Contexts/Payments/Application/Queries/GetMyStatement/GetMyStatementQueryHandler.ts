import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IStatementQueries } from '@Contexts/Payments/Application/Ports/IStatementQueries';
import { StatementView } from '@Contexts/Payments/Application/ReadModel/StatementView';
import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';

/** The range of days asked for: from `from` up to the day before `to`, each YYYY-MM-DD. */
export interface GetMyStatementQuery {
  from: string;
  to: string;
}

/**
 * A signed-in account reads the statement of the money of its own bookings: every movement over the range, oldest first, and the
 * balance at its end. An account that hosts nothing reads no lines, and a balance of zero (docs/adr/0037-the-host-statement.md).
 */
export class GetMyStatementQueryHandler extends QueryHandler<
  IStatementQueries,
  GetMyStatementQuery,
  IResult<StatementView>
> {
  async execute({ from, to }: GetMyStatementQuery, context: ExecutionContext): Promise<IResult<StatementView>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    const range = StatementRange.from({ from, to });
    if (range.isFailure()) return Result.fail(range.error);

    return Result.ok(await this.queries.ofHost(caller.data.value, range.data));
  }
}
