import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  ExperienceLocationMissing,
  NotAnExperienceOrganiser,
} from '@Contexts/Experiences/Domain/Experience/ExperienceExceptions';
import { isCalendarDay } from '@Contexts/Experiences/Domain/Experience/OpeningHoursRules';
import { ExperienceActor, ExperienceOrganiser, mayChange } from '@Contexts/Experiences/Domain/Experience/Organiser';

import { ExperienceOccurrenceSnapshot, OCCURRENCE_STATUSES, OccurrenceStatus } from './DTOs';
import { OccurrenceCancelledEvent, OccurrenceScheduledEvent } from './ExperienceOccurrenceEvents';
import {
  EndBeforeStart,
  InvalidCapacity,
  InvalidOccurrenceTime,
  InvalidRepeatUntil,
  OccurrenceAlreadyCancelled,
  OccurrenceInPast,
  OccurrenceOver,
  ScheduleTooFar,
  TooManyOccurrences,
} from './ExperienceOccurrenceExceptions';
import { addDays, instantIn, localDateTimeOf } from './LocalTime';

const DAY_MS = 86_400_000;
/** No occurrence starts more than six months after now (the experience-catalog storm). */
export const HORIZON_DAYS = 183;
/** One schedule creates at most this many occurrences. */
export const OCCURRENCES_AT_ONCE_MAX = 27;
export const CAPACITY_MAX = 100_000;

/** The experience an occurrence is scheduled for, as the schedule reads it: its id, its organiser, the time zone of its place. */
export interface ScheduledExperience {
  id: string;
  organiser: ExperienceOrganiser;
  /** Null until the experience is placed: it then has no occurrence. */
  timeZone: string | null;
}

/** What an organiser asks to schedule, each value as it was given: checked here. */
export interface ScheduleRequest {
  /** `YYYY-MM-DDTHH:MM`, on a clock of the place. */
  start: unknown;
  end: unknown;
  capacity?: unknown;
  /** A day `YYYY-MM-DD` of the place: the schedule is repeated every week until it, inclusive. */
  repeatWeeklyUntil?: unknown;
}

/**
 * A dated occurrence of an experience (ADR 155, the experience-catalog storm): a start and an end on a clock of the place, kept with
 * the instants they are in UTC and the zone they were read in, an optional capacity its organiser declares, and a status, scheduled
 * or cancelled. An aggregate of its own: Tickets will count against its capacity. Its id is born here, when it is scheduled; a weekly
 * schedule is expanded at once into occurrences, never kept as a rule a reader must evaluate.
 */
export class ExperienceOccurrence extends AggregateRoot {
  readonly #experienceId: string;
  readonly #organiser: ExperienceOrganiser;
  readonly #timeZone: string;
  readonly #start: string;
  readonly #end: string;
  readonly #startsAt: string;
  readonly #endsAt: string;
  readonly #capacity: number | null;
  readonly #scheduledAt: string;
  #status: OccurrenceStatus;
  #cancelledAt: string | null;

  private constructor(id: Id, version: number, s: Omit<ExperienceOccurrenceSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#experienceId = s.experienceId;
    this.#organiser = { accountId: s.accountId, organisationId: s.organisationId };
    this.#timeZone = s.timeZone;
    this.#start = s.start;
    this.#end = s.end;
    this.#startsAt = s.startsAt;
    this.#endsAt = s.endsAt;
    this.#capacity = s.capacity;
    this.#scheduledAt = s.scheduledAt;
    this.#status = s.status;
    this.#cancelledAt = s.cancelledAt;
  }

  /**
   * Its organiser schedules occurrences of a placed experience: one, from `start` to `end` on a clock of its place, or one every week
   * from it until `repeatWeeklyUntil` inclusive, each keeping the wall-clock times of the first across a change of the clocks; each
   * with the capacity given or none. The first starts from now on, each ends after it starts, a schedule creates at most 27, and none
   * starts more than six months after now; each refusal by its own name, and a refused schedule creates nothing. One fact for each.
   */
  static schedule(input: {
    experience: ScheduledExperience;
    by: ExperienceActor;
    request: ScheduleRequest;
    now: Date;
  }): IResult<ExperienceOccurrence[]> {
    const { experience, by, request, now } = input;
    if (!mayChange(experience.organiser, by)) return Result.fail(new NotAnExperienceOrganiser());
    const zone = experience.timeZone;
    if (zone === null) return Result.fail(new ExperienceLocationMissing('scheduling its occurrences'));

    const start = localDateTimeOf(request.start);
    if (start === null) return Result.fail(new InvalidOccurrenceTime(request.start));
    const end = localDateTimeOf(request.end);
    if (end === null) return Result.fail(new InvalidOccurrenceTime(request.end));
    const firstStart = instantIn(zone, start.day, start.time);
    if (instantIn(zone, end.day, end.time) <= firstStart) {
      return Result.fail(new EndBeforeStart(String(request.start), String(request.end)));
    }
    if (firstStart < now) return Result.fail(new OccurrenceInPast(String(request.start)));

    const capacity = request.capacity ?? null;
    if (
      capacity !== null &&
      (!Number.isInteger(capacity) || (capacity as number) < 1 || (capacity as number) > CAPACITY_MAX)
    ) {
      return Result.fail(new InvalidCapacity(request.capacity));
    }

    const until = request.repeatWeeklyUntil ?? null;
    if (until !== null && (!isCalendarDay(until) || until < start.day)) {
      return Result.fail(new InvalidRepeatUntil(request.repeatWeeklyUntil));
    }

    // Each week keeps the wall-clock times of the first: the days move by seven, the times are read again in the zone.
    const weeks: { start: string; end: string }[] = [];
    for (let week = 0; week <= OCCURRENCES_AT_ONCE_MAX; week++) {
      const day = addDays(start.day, week * 7);
      if (week > 0 && (until === null || day > until)) break;
      weeks.push({ start: `${day}T${start.time}`, end: `${addDays(end.day, week * 7)}T${end.time}` });
    }
    if (weeks.length > OCCURRENCES_AT_ONCE_MAX) return Result.fail(new TooManyOccurrences(OCCURRENCES_AT_ONCE_MAX));

    const horizon = now.getTime() + HORIZON_DAYS * DAY_MS;
    const at = now.toISOString();
    const occurrences: ExperienceOccurrence[] = [];
    for (const each of weeks) {
      const startsAt = instantIn(zone, each.start.slice(0, 10), each.start.slice(11));
      const endsAt = instantIn(zone, each.end.slice(0, 10), each.end.slice(11));
      if (startsAt.getTime() > horizon) return Result.fail(new ScheduleTooFar(each.start));
      if (endsAt <= startsAt) return Result.fail(new EndBeforeStart(each.start, each.end));

      const occurrence = new ExperienceOccurrence(Id.generate(), 0, {
        experienceId: experience.id,
        accountId: experience.organiser.accountId,
        organisationId: experience.organiser.organisationId,
        timeZone: zone,
        start: each.start,
        end: each.end,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        capacity: capacity as number | null,
        status: 'scheduled',
        scheduledAt: at,
        cancelledAt: null,
      });
      occurrence.record(
        OccurrenceScheduledEvent.set({
          occurrenceId: occurrence._id.value,
          experienceId: experience.id,
          startsAt: occurrence.#startsAt,
          endsAt: occurrence.#endsAt,
          capacity: occurrence.#capacity,
          by: by.id.value,
          at,
        }),
      );
      occurrences.push(occurrence);
    }
    return Result.ok(occurrences);
  }

  /** Rebuilds an occurrence from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ExperienceOccurrenceSnapshot): ExperienceOccurrence {
    const { id, version, ...rest } = snapshot;
    const corrupted = (why: string) => new Error(`Corrupted occurrence ${id}: ${why}`);
    if (!id || !rest.experienceId || !rest.accountId || !rest.timeZone || !OCCURRENCE_STATUSES.includes(rest.status)) {
      throw corrupted('identity, experience, organiser, zone or status');
    }
    if (localDateTimeOf(rest.start) === null || localDateTimeOf(rest.end) === null) throw corrupted('local times');
    const startsAt = new Date(rest.startsAt).getTime();
    const endsAt = new Date(rest.endsAt).getTime();
    if (Number.isNaN(startsAt) || Number.isNaN(endsAt) || endsAt <= startsAt) throw corrupted('instants');
    if (
      rest.capacity !== null &&
      (!Number.isInteger(rest.capacity) || rest.capacity < 1 || rest.capacity > CAPACITY_MAX)
    ) {
      throw corrupted('capacity');
    }
    if ((rest.status === 'cancelled') !== (rest.cancelledAt !== null)) throw corrupted('cancelled without its time');
    return new ExperienceOccurrence(new Id(id), version, rest);
  }

  /** The experience it is an occurrence of. */
  get experienceId(): string {
    return this.#experienceId;
  }

  /** The organiser of its experience, as it was when it was scheduled: an experience's organiser never changes. */
  get organiser(): ExperienceOrganiser {
    return { ...this.#organiser };
  }

  get status(): OccurrenceStatus {
    return this.#status;
  }

  /**
   * Its organiser cancels a scheduled occurrence: it stays, marked cancelled, and leaves the search on its dates. One already
   * cancelled, or already over by now, is refused by name.
   */
  cancel(by: ExperienceActor, at: Date): IResult<string> {
    if (!mayChange(this.#organiser, by)) return Result.fail(new NotAnExperienceOrganiser());
    if (this.#status === 'cancelled') return Result.fail(new OccurrenceAlreadyCancelled());
    if (new Date(this.#endsAt) <= at) return Result.fail(new OccurrenceOver(this.#endsAt));

    this.#status = 'cancelled';
    this.#cancelledAt = at.toISOString();
    this.record(
      OccurrenceCancelledEvent.set({
        occurrenceId: this._id.value,
        experienceId: this.#experienceId,
        by: by.id.value,
        at: this.#cancelledAt,
      }),
    );
    return Result.ok(this._id.value);
  }

  toSnapshot(): ExperienceOccurrenceSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      experienceId: this.#experienceId,
      accountId: this.#organiser.accountId,
      organisationId: this.#organiser.organisationId,
      timeZone: this.#timeZone,
      start: this.#start,
      end: this.#end,
      startsAt: this.#startsAt,
      endsAt: this.#endsAt,
      capacity: this.#capacity,
      status: this.#status,
      scheduledAt: this.#scheduledAt,
      cancelledAt: this.#cancelledAt,
    };
  }
}
