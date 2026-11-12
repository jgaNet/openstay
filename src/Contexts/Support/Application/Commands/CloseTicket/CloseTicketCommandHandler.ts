import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { ITicketRepository } from '@Contexts/Support/Domain/Ticket/Ports/ITicketRepository';

import { CloseTicketCommandEvent } from './CloseTicketCommandEvent';

/**
 * The ticket's account or an administrator closes it (request 74). To anyone else the ticket does not exist. Closing a closed ticket changes
 * nothing, so it is answered with the ticket's id and saved as it is not.
 */
export class CloseTicketCommandHandler extends CommandHandler<CloseTicketCommandEvent> {
  constructor(
    private readonly tickets: ITicketRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: CloseTicketCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const ticket = await this.tickets.findById(payload.ticketId);
    if (!ticket) return Result.fail(new NotFoundException('Support', 'Ticket not found'));

    const snapshot = ticket.toSnapshot();
    if (snapshot.accountId !== by.data.value && !(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotFoundException('Support', 'Ticket not found'));
    }
    if (snapshot.status === 'closed') return Result.ok({ id: payload.ticketId });

    const closed = ticket.close({ by: by.data.value, at: this.clock() });
    if (closed.isFailure()) return closed;

    const saved = await this.tickets.save(ticket);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(ticket, context);
    return Result.ok({ id: payload.ticketId });
  }
}
