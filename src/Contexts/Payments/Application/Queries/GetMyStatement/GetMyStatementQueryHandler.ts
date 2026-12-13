import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Currency } from '@SharedKernel/Domain/Money';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { Statement } from '@Contexts/Payments/Domain/Statement/StatementReadModels';
import { IStatementQueries } from '@Contexts/Payments/Domain/Statement/Ports/IStatementQueries';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

export type GetMyStatementQuery = { from: unknown; to: unknown; currency?: unknown };

/**
 * A host reads their statement over a range of days, in one currency: every movement of money of their bookings in it, the oldest
 * first, and what Port Ouvert holds for the host in it up to the range's end (ADR 39, ADR 88). The euro when no currency is asked; a
 * currency that is not one of the four is refused. Only a host has one, so any other caller is refused as a non-host is for payouts
 * (ADR 37).
 */
export class GetMyStatementQueryHandler extends QueryHandler<
  IStatementQueries,
  GetMyStatementQuery,
  IResult<Statement>
> {
  constructor(
    queries: IStatementQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(query: GetMyStatementQuery, context: ExecutionContext): Promise<IResult<Statement>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.fail(hostId.error);

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const range = StatementRange.create(query);
    if (range.isFailure()) return Result.fail(range.error);

    const asked = query.currency === undefined ? Result.ok(Currency.default()) : Currency.create(query.currency);
    if (asked.isFailure()) return Result.fail(asked.error);

    return Result.ok(await this.queries.findStatement(hostId.data.value, range.data, asked.data.code));
  }
}
