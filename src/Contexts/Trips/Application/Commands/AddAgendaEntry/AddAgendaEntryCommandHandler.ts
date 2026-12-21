import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { AddAgendaEntryCommandEvent } from './AddAgendaEntryCommandEvent';

/**
 * A signed-in account keeps something to do in their own agenda (ADR 193), opened with it if it was not yet: never a trip. The
 * agenda is the caller's, never one named by the client. Refused InvalidVisit, DuplicateAgendaEntry or TooManyAgendaEntries. The
 * result is `{ id }`.
 */
export class AddAgendaEntryCommandHandler extends CommandHandler<AddAgendaEntryCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AddAgendaEntryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const at = this.clock();

    const found = await this.agendas.findByOwner(caller.data.value);
    const agenda = found
      ? Result.ok(found)
      : Agenda.open({ ownerId: caller.data.value, calendarSecret: this.secrets.generate(), at });
    if (agenda.isFailure()) return agenda;
    const added = agenda.data.keep({ entry: payload.entry, at });
    if (added.isFailure()) return added;

    const saved = await this.agendas.save(agenda.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(agenda.data, context);
    return Result.ok({ id: added.data });
  }
}
