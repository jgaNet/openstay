import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITicketQueries } from '@Contexts/Support/Domain/Ticket/Ports/ITicketQueries';
import { TicketView } from '@Contexts/Support/Domain/Ticket/ReadModels';

export type GetMyTicketsQuery = Record<string, never>;

/** The signed-in account's own tickets, the most recently opened first (request 74). */
export class GetMyTicketsQueryHandler extends QueryHandler<ITicketQueries, GetMyTicketsQuery, IResult<TicketView[]>> {
  async execute(_: GetMyTicketsQuery, context: ExecutionContext): Promise<IResult<TicketView[]>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);
    return Result.ok(await this.queries.listByAccount(by.data.value));
  }
}
