import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { Ticket } from '@Contexts/Support/Domain/Ticket/Ticket';
import { ITicketRepository } from '@Contexts/Support/Domain/Ticket/Ports/ITicketRepository';

import { OpenTicketCommandEvent } from './OpenTicketCommandEvent';

/** Any signed-in account opens a ticket: its subject and first message, and the ticket is `open` (request 74). The result is its id. */
export class OpenTicketCommandHandler extends CommandHandler<OpenTicketCommandEvent> {
  constructor(
    private readonly tickets: ITicketRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: OpenTicketCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return by;

    const ticket = Ticket.raise({
      accountId: by.data.value,
      subject: payload.subject,
      text: payload.text,
      at: this.clock(),
    });
    if (ticket.isFailure()) return ticket;

    const saved = await this.tickets.save(ticket.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(ticket.data, context);
    return Result.ok({ id: ticket.data.toSnapshot().id });
  }
}
