import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { TICKET_STATUSES, TicketStatus } from '@Contexts/Support/Domain/Ticket/DTOs';
import { InvalidTicketStatus } from '@Contexts/Support/Domain/Ticket/TicketExceptions';
import { ITicketQueries } from '@Contexts/Support/Domain/Ticket/Ports/ITicketQueries';
import { TicketView } from '@Contexts/Support/Domain/Ticket/ReadModels';

export type GetTicketsQuery = { status?: string };

/**
 * The administrators' listing of tickets, the oldest first, every status or one of them (request 74). Anyone else is refused; a status
 * other than open, answered or closed is refused as the domain's value, after the administrator check.
 */
export class GetTicketsQueryHandler extends QueryHandler<ITicketQueries, GetTicketsQuery, IResult<TicketView[]>> {
  constructor(
    queries: ITicketQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  /** Only an administrator asks this (hardening PR 17: an administrator's check is the guard's, before anything is read). */
  protected async guard(_: unknown, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);
    if (!(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotAllowedException('Support', 'Only an administrator lists the tickets'));
    }
    return Result.ok();
  }

  async execute({ status }: GetTicketsQuery, _context: ExecutionContext): Promise<IResult<TicketView[]>> {
    if (status !== undefined && !TICKET_STATUSES.includes(status as TicketStatus)) {
      return Result.fail(new InvalidTicketStatus(status));
    }
    return Result.ok(await this.queries.listByStatus(status === undefined ? null : (status as TicketStatus)));
  }
}
