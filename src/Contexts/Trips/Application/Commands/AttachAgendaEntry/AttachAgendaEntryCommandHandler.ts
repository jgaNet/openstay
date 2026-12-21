import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';
import { visitOfEntry } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';

import { AttachAgendaEntryCommandEvent } from './AttachAgendaEntryCommandEvent';

/**
 * The owner attaches an entry of their own agenda to a trip they are a member of (ADR 193): it leaves the agenda and becomes a visit
 * of the trip with the same id, shared with the group. Both are saved in the one transaction of the command: the thing is in one
 * place at a time. Refused NotATripMember, VisitOutsideTrip or TooManyVisits. The result is `{ id, tripId }`.
 */
export class AttachAgendaEntryCommandHandler extends CommandHandler<AttachAgendaEntryCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AttachAgendaEntryCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const agenda = await this.agendas.findByOwner(by);
    if (!agenda) return Result.fail(new NotFoundException('Trips', 'Agenda entry not found'));
    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const entry = agenda.handOver({ entryId: payload.entryId, tripId: trip.id, at });
    if (entry.isFailure()) return entry;
    const taken = trip.takeFromAgenda({ by, ...visitOfEntry(entry.data), at });
    if (taken.isFailure()) return taken;

    const savedTrip = await this.trips.save(trip);
    if (savedTrip.isFailure()) return savedTrip;
    const savedAgenda = await this.agendas.save(agenda);
    if (savedAgenda.isFailure()) return savedAgenda;

    this.publishDomainEvents(trip, context);
    this.publishDomainEvents(agenda, context);
    return Result.ok({ id: taken.data, tripId: trip.id });
  }
}
