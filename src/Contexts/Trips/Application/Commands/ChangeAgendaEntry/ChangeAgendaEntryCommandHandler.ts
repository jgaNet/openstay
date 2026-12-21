import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { ChangeAgendaEntryCommandEvent } from './ChangeAgendaEntryCommandEvent';

/** The owner changes an entry of their own agenda (ADR 192): an entry of anyone else's is not found. Refused InvalidVisit or DuplicateAgendaEntry. */
export class ChangeAgendaEntryCommandHandler extends CommandHandler<ChangeAgendaEntryCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ChangeAgendaEntryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;

    const agenda = await this.agendas.findByOwner(caller.data.value);
    if (!agenda) return Result.fail(new NotFoundException('Trips', 'Agenda entry not found'));
    const changed = agenda.changeEntry({ entryId: payload.entryId, changes: payload.changes ?? {}, at: this.clock() });
    if (changed.isFailure()) return changed;

    const saved = await this.agendas.save(agenda);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(agenda, context);
    return Result.ok({ id: changed.data });
  }
}
