import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IVisitTimeZones } from '@Contexts/Trips/Application/Ports/IVisitTimeZones';
import { ITripRepository } from '@Contexts/Trips/Domain/Trip/Ports/ITripRepository';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';

import { RemindVisitsCommandEvent } from './RemindVisitsCommandEvent';

/** At most this many trips are read in one run; a longer backlog is taken by the next run, a minute later. */
export const REMINDING_BATCH = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The sweep of the storm visit-reminder-push: each run reads only the trips whose next reminder still to be told falls by tomorrow,
 * wide enough for every time zone, and asks each trip which reminders have fallen due, reading each visit's hour on its place's clocks
 * (VisitReminderDue, told on the member's devices by Notifications). A trip with nothing due is not saved; the cost of a run follows
 * the reminders near their time, not the number of trips.
 */
export class RemindVisitsCommandHandler extends CommandHandler<RemindVisitsCommandEvent> {
  constructor(
    private readonly trips: ITripRepository,
    private readonly zones: IVisitTimeZones,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_event: RemindVisitsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const tomorrow = new Date(at.getTime() + DAY_MS).toISOString().slice(0, 10);
    const candidates = await this.trips.findWithRemindersBy(tomorrow, REMINDING_BATCH);

    const told: Trip[] = [];
    for (const trip of candidates) {
      const zones: Record<string, string> = {};
      for (const { visitId, lat, lng } of trip.reminderPlaces()) {
        const zone = await this.zones.zoneAt(lat, lng);
        if (zone) zones[visitId] = zone;
      }
      if (trip.dueReminders({ at, zones }) > 0) told.push(trip);
    }

    for (const trip of told) {
      const saved = await this.trips.save(trip);
      if (saved.isFailure()) return saved;
    }
    for (const trip of told) this.publishDomainEvents(trip, context);
    return Result.ok({ told: told.length });
  }
}
