import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { RemoveAgendaEntryCommandEvent } from './RemoveAgendaEntryCommandEvent';

/** The owner removes an entry of their own agenda (ADR 193): an entry of anyone else's is not found. */
export class RemoveAgendaEntryCommandHandler extends CommandHandler<RemoveAgendaEntryCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: RemoveAgendaEntryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const agenda = await this.agendas.findByOwner(caller.data.value);
    if (!agenda) return Result.fail(new NotFoundException('Trips', 'Agenda entry not found'));
    const removed = agenda.removeEntry({ entryId: payload.entryId, at: this.clock() });
    if (removed.isFailure()) return removed;

    const saved = await this.agendas.save(agenda);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(agenda, context);
    return Result.ok({ id: removed.data });
  }
}
