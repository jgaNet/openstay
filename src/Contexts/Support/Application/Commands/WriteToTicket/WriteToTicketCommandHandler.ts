import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { ITicketRepository } from '@Contexts/Support/Domain/Ticket/Ports/ITicketRepository';

import { WriteToTicketCommandEvent } from './WriteToTicketCommandEvent';

/**
 * The ticket's account or an administrator writes a message on it (request 74). To anyone else the ticket does not exist. The ticket is
 * saved at the version it was read at, so of two messages written at once each is kept in turn, and the second is decided on the first.
 */
export class WriteToTicketCommandHandler extends CommandHandler<WriteToTicketCommandEvent> {
  constructor(
    private readonly tickets: ITicketRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: WriteToTicketCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const ticket = await this.tickets.findById(payload.ticketId);
    if (!ticket) return Result.fail(new NotFoundException('Support', 'Ticket not found'));

    const byAccount = ticket.toSnapshot().accountId === by.data.value;
    if (!byAccount && !(await this.administrators.isAdministrator(by.data.value))) {
      return Result.fail(new NotFoundException('Support', 'Ticket not found'));
    }

    const written = ticket.write({ by: by.data.value, byAccount, text: payload.text, at: this.clock() });
    if (written.isFailure()) return written;

    const saved = await this.tickets.save(ticket);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(ticket, context);
    return Result.ok({ id: payload.ticketId });
  }
}
