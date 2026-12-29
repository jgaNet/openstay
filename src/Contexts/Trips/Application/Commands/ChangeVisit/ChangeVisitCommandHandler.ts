import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';
import { stageOfNight } from '@Contexts/Trips/Domain/Trip/TripNow';
import { ITripWeather } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { tripNotFound } from '@Contexts/Trips/Application/TripNotFound';

import { ChangeVisitCommandEvent } from './ChangeVisitCommandEvent';

const DAY = 24 * 60 * 60 * 1000;

/**
 * A member changes a visit. (ADR 179). A trip the caller is not a member of is refused NotATripMember. Moved, a visit goes only to a
 * moment still to come at the place (VisitInThePast): the place's offset from UTC is the forecast's, asked only when the day it goes
 * to is near enough for the offset to matter; with none, UTC's.
 */
export class ChangeVisitCommandHandler extends CommandHandler<ChangeVisitCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly clock: Clock,
    private readonly weather: ITripWeather,
  ) {
    super();
  }

  async execute({ payload }: ChangeVisitCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const trip = await this.trips.findById(payload.tripId);
    if (!trip || trip.deleted) return Result.fail(tripNotFound());

    const offsetSeconds = await this.offsetAt(trip, payload, at);
    const done = trip.changeVisit({ by, visitId: payload.visitId, changes: payload.changes, at, offsetSeconds });
    if (done.isFailure()) return done;

    const saved = await this.trips.save(trip);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(trip, context);
    return Result.ok({ id: payload.visitId });
  }

  /** The offset from UTC of where the visit is moved to: its stage that night, else its own place; 0 when not needed or not known. */
  private async offsetAt(trip: Trip, payload: ChangeVisitCommandEvent['payload'], at: Date): Promise<number> {
    const snapshot = trip.toSnapshot();
    const visit = snapshot.visits.find(v => v.id === payload.visitId);
    if (!visit) return 0;
    const day = typeof payload.changes.day === 'string' ? payload.changes.day : visit.day;
    const moved = day !== visit.day || ('time' in payload.changes && payload.changes.time !== visit.time);
    const [yesterday, tomorrow] = [new Date(at.getTime() - DAY), new Date(at.getTime() + DAY)].map(d =>
      d.toISOString().slice(0, 10),
    );
    if (!moved || day < yesterday || day > tomorrow) return 0;
    const place = [stageOfNight(snapshot.stages, day)?.place, visit.place].find(
      (p): p is { name: string; lat: number; lng: number } =>
        !!p && typeof p.lat === 'number' && typeof p.lng === 'number',
    );
    if (!place) return 0;
    const forecast = await this.weather.forecastAt({ lat: place.lat, lng: place.lng }, 1);
    return forecast.isSuccess() ? forecast.data.utcOffsetSeconds : 0;
  }
}
