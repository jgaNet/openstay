import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { PassActivityCommandEvent } from './PassActivityCommandEvent';

/**
 * A signed-in account passes a thing to do found in a search (the storm fresh-proposals), named by its source's id: their own
 * searches no longer propose it. The pass is kept in their agenda, opened with it if it was not yet. Refused InvalidProposal. The
 * result is `{ id }`, the activity's.
 */
export class PassActivityCommandHandler extends CommandHandler<PassActivityCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PassActivityCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const at = this.clock();

    const found = await this.agendas.findByOwner(caller.data.value);
    const agenda = found
      ? Result.ok(found)
      : Agenda.open({ ownerId: caller.data.value, calendarSecret: this.secrets.generate(), at });
    if (agenda.isFailure()) return agenda;
    const passed = agenda.data.pass({ activityId: payload.activityId, at });
    if (passed.isFailure()) return passed;

    const saved = await this.agendas.save(agenda.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(agenda.data, context);
    return Result.ok({ id: passed.data });
  }
}
