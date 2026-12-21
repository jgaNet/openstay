import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ITripSecrets } from '@Contexts/Trips/Application/Ports/ITripSecrets';
import { Agenda } from '@Contexts/Trips/Domain/Agenda/Agenda';
import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { TripDeletedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';

/** How many times the reaction re-reads an agenda when another writer saved it first. */
const CONFLICT_ATTEMPTS = 3;

/**
 * A trip was deleted, and what its members kept for themselves goes back to them (ADR 193): each visit that came from an agenda
 * returns to the agenda of the member who attached it, with the same id. A visit already back is not taken twice, so a fact told
 * twice changes nothing; an agenda full keeps the rest out and the trip's visits are gone with it.
 */
export class ReturnAgendaVisitsOnTripDeletedHandler extends EventHandler<TripDeletedEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly agendas: IAgendaRepository,
    private readonly secrets: ITripSecrets,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: TripDeletedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const trip = await this.trips.findById(event.payload.tripId);
    if (!trip) return Result.ok();
    const returning = trip.visitsFromAgendas();
    const owners = [...new Set(returning.map(each => each.accountId))];
    for (const owner of owners) {
      for (let attempt = 1; ; attempt++) {
        const at = this.clock();
        const found = await this.agendas.findByOwner(owner);
        const agenda = found
          ? Result.ok(found)
          : Agenda.open({ ownerId: owner, calendarSecret: this.secrets.generate(), at });
        if (agenda.isFailure()) return agenda;
        for (const each of returning.filter(r => r.accountId === owner)) {
          const back = agenda.data.takeBack({ visit: each.visit, source: each.source, tripId: trip.id, at });
          if (back.isFailure()) break;
        }
        const saved = await this.agendas.save(agenda.data);
        if (saved.isFailure()) {
          if (saved.error.type === 'ConcurrencyConflict' && attempt < CONFLICT_ATTEMPTS) continue;
          return saved;
        }
        publishDomainEvents(agenda.data, context);
        break;
      }
    }
    return Result.ok();
  }
}
