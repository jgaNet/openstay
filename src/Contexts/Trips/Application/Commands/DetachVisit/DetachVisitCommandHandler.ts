import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { DetachVisitCommandEvent } from './DetachVisitCommandEvent';

/**
 * A member detaches a visit from a trip (ADR 193): it leaves the trip and comes back into the agenda of the member who detaches it,
 * opened with it if it was not yet, with the same id. Both are saved in the one transaction of the command. Refused NotATripMember
 * or TooManyAgendaEntries. The result is `{ id }`.
 */
export class DetachVisitCommandHandler extends CommandHandler<DetachVisitCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly agendas: IAgendaRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DetachVisitCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());
    const detached = trip.detachVisit({ by, visitId: payload.visitId, at });
    if (detached.isFailure()) return detached;

    const found = await this.agendas.findByOwner(by);
    const agenda = found ? Result.ok(found) : Agenda.open({ ownerId: by, calendarSecret: this.secrets.generate(), at });
    if (agenda.isFailure()) return agenda;
    const back = agenda.data.takeBack({ ...detached.data, tripId: trip.id, at });
    if (back.isFailure()) return back;

    const savedTrip = await this.trips.save(trip);
    if (savedTrip.isFailure()) return savedTrip;
    const savedAgenda = await this.agendas.save(agenda.data);
    if (savedAgenda.isFailure()) return savedAgenda;

    this.publishDomainEvents(trip, context);
    this.publishDomainEvents(agenda.data, context);
    return Result.ok({ id: payload.visitId });
  }
}
