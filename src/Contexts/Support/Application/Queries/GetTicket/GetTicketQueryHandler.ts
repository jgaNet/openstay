import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { ITicketQueries } from '@Contexts/Support/Domain/Ticket/Ports/ITicketQueries';
import { TicketDetailView } from '@Contexts/Support/Domain/Ticket/ReadModels';

export type GetTicketQuery = { id: string };

/** A ticket is read by its account and by the administrators; to anyone else it does not exist (request 74). */
export class GetTicketQueryHandler extends QueryHandler<ITicketQueries, GetTicketQuery, IResult<TicketDetailView>> {
  constructor(
    queries: ITicketQueries,
    private readonly administrators: IAdministrators,
  ) {
    super(queries);
  }

  async execute({ id }: GetTicketQuery, context: ExecutionContext): Promise<IResult<TicketDetailView>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);

    const ticket = await this.queries.findView(id);
    if (!ticket) return Result.fail(new NotFoundException('Support', 'Ticket not found'));
    if (ticket.accountId !== by.data.value && !(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotFoundException('Support', 'Ticket not found'));
    }
    return Result.ok(ticket);
  }
}
