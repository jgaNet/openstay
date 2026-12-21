import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';

import { RenewAgendaCalendarLinkCommandEvent } from './RenewAgendaCalendarLinkCommandEvent';

/**
 * The owner renews their agenda's calendar link (ADR 193), and the old one reads nothing from then on; an agenda not yet opened is
 * opened with its first link. The result is `{ secret }`.
 */
export class RenewAgendaCalendarLinkCommandHandler extends CommandHandler<RenewAgendaCalendarLinkCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: RenewAgendaCalendarLinkCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const at = this.clock();

    const found = await this.agendas.findByOwner(caller.data.value);
    const agenda = found
      ? Result.ok(found)
      : Agenda.open({ ownerId: caller.data.value, calendarSecret: this.secrets.generate(), at });
    if (agenda.isFailure()) return agenda;
    const secret = agenda.data.renewLink({ calendarSecret: this.secrets.generate(), at });
    if (secret.isFailure()) return secret;

    const saved = await this.agendas.save(agenda.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(agenda.data, context);
    return Result.ok({ secret: secret.data });
  }
}
