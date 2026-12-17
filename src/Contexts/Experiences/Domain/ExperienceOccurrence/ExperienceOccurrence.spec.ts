import { Id } from '@Architecture/Domain';

import { ExperienceActor, Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';

import { ExperienceOccurrence, ScheduleRequest, ScheduledExperience } from './ExperienceOccurrence';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const typeOf = (error: unknown) => (error as { type?: string } | undefined)?.type;
const account = (id: string, permission: Permission | null = null): ExperienceActor => ({ id: new Id(id), permission });
const recorded = (occurrence: ExperienceOccurrence) =>
  occurrence.pullDomainEvents().map(event => event.constructor.name);

const placed: ScheduledExperience = {
  id: 'exp-1',
  organiser: { accountId: 'alice', organisationId: null },
  timeZone: 'Europe/Paris',
};

const schedule = (request: ScheduleRequest, by = account('alice'), experience = placed, now = NOW) =>
  ExperienceOccurrence.schedule({ experience, by, request, now });

describe('ExperienceOccurrence (the experience-catalog storm)', () => {
  it('is scheduled by its organiser with an id born here, its local times kept with their instants in UTC, recording OccurrenceScheduled', () => {
    const scheduled = schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:30', capacity: 12 });
    expect(scheduled.isSuccess()).toBe(true);
    const [occurrence] = scheduled.data!;
    expect(occurrence._id.value).toBeTruthy();
    expect(occurrence.toSnapshot()).toMatchObject({
      experienceId: 'exp-1',
      accountId: 'alice',
      timeZone: 'Europe/Paris',
      start: '2027-03-10T10:00',
      end: '2027-03-10T12:30',
      startsAt: '2027-03-10T09:00:00.000Z',
      endsAt: '2027-03-10T11:30:00.000Z',
      capacity: 12,
      status: 'scheduled',
      cancelledAt: null,
      version: 0,
    });
    expect(recorded(occurrence)).toEqual(['OccurrenceScheduledEvent']);
  });

  it('is repeated every week until a day, inclusive, each keeping its local time across the change of the clocks', () => {
    // Europe/Paris moves from UTC+1 to UTC+2 on 28 March 2027.
    const scheduled = schedule({ start: '2027-03-20T19:00', end: '2027-03-20T21:00', repeatWeeklyUntil: '2027-04-03' });
    const snapshots = scheduled.data!.map(occurrence => occurrence.toSnapshot());
    expect(snapshots.map(each => [each.start, each.startsAt])).toEqual([
      ['2027-03-20T19:00', '2027-03-20T18:00:00.000Z'],
      ['2027-03-27T19:00', '2027-03-27T18:00:00.000Z'],
      ['2027-04-03T19:00', '2027-04-03T17:00:00.000Z'],
    ]);
    expect(new Set(snapshots.map(each => each.id)).size).toBe(3);
    expect(scheduled.data!.flatMap(recorded)).toEqual(Array(3).fill('OccurrenceScheduledEvent'));
  });

  it('is scheduled by the owner or a manager of its organisation, never by a viewer or a stranger (NotAnExperienceOrganiser)', () => {
    const ofOrganisation = { ...placed, organiser: { accountId: 'alice', organisationId: 'org-1' } };
    const request = { start: '2027-03-10T10:00', end: '2027-03-10T12:00' };
    expect(schedule(request, account('m', 'manager'), ofOrganisation).isSuccess()).toBe(true);
    expect(typeOf(schedule(request, account('v', 'viewer'), ofOrganisation).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf(schedule(request, account('bob')).error)).toBe('NotAnExperienceOrganiser');
  });

  it('is scheduled only for a placed experience (ExperienceLocationMissing)', () => {
    const unplaced = { ...placed, timeZone: null };
    expect(
      typeOf(schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00' }, account('alice'), unplaced).error),
    ).toBe('ExperienceLocationMissing');
  });

  it('refuses each wrong value by its own name, and a refused schedule creates nothing', () => {
    const at = (request: Partial<ScheduleRequest>) =>
      typeOf(schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00', ...request }).error);
    expect(at({ start: '2027-03-10 10:00' })).toBe('InvalidOccurrenceTime');
    expect(at({ end: '2027-02-30T12:00' })).toBe('InvalidOccurrenceTime');
    expect(at({ end: '2027-03-10T10:00' })).toBe('EndBeforeStart');
    expect(at({ end: '2027-03-10T09:00' })).toBe('EndBeforeStart');
    expect(at({ start: '2027-03-01T10:00', end: '2027-03-01T12:00' })).toBe('OccurrenceInPast');
    for (const capacity of [0, 1.5, 100_001, '10']) expect(at({ capacity })).toBe('InvalidCapacity');
    expect(at({ capacity: 100_000 })).toBeUndefined();
    expect(at({ repeatWeeklyUntil: '2027-03-09' })).toBe('InvalidRepeatUntil');
    expect(at({ repeatWeeklyUntil: '2027-02-31' })).toBe('InvalidRepeatUntil');
  });

  it('starts no occurrence more than six months (183 days) after now (ScheduleTooFar)', () => {
    // Now is 10:00 UTC on 1 March 2027; 183 days later is 10:00 UTC (12:00 in Paris) on 31 August 2027.
    expect(schedule({ start: '2027-08-31T12:00', end: '2027-08-31T13:00' }).isSuccess()).toBe(true);
    expect(typeOf(schedule({ start: '2027-08-31T12:01', end: '2027-08-31T13:00' }).error)).toBe('ScheduleTooFar');
    expect(
      typeOf(schedule({ start: '2027-08-20T12:00', end: '2027-08-20T13:00', repeatWeeklyUntil: '2027-09-03' }).error),
    ).toBe('ScheduleTooFar');
  });

  it('creates at most 27 occurrences at once (TooManyOccurrences)', () => {
    const weekly = (until: string) =>
      schedule({ start: '2027-03-02T10:00', end: '2027-03-02T11:00', repeatWeeklyUntil: until });
    expect(weekly('2027-08-31').data).toHaveLength(27);
    expect(typeOf(weekly('2027-09-07').error)).toBe('TooManyOccurrences');
    expect(typeOf(weekly('2099-01-01').error)).toBe('TooManyOccurrences');
  });

  it('is cancelled by its organiser, stays marked cancelled and records OccurrenceCancelled; never twice (OccurrenceAlreadyCancelled)', () => {
    const [occurrence] = schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00' }).data!;
    occurrence.pullDomainEvents();
    expect(typeOf(occurrence.cancel(account('bob'), NOW).error)).toBe('NotAnExperienceOrganiser');
    expect(occurrence.cancel(account('alice'), NOW).isSuccess()).toBe(true);
    expect(occurrence.toSnapshot()).toMatchObject({ status: 'cancelled', cancelledAt: NOW.toISOString() });
    expect(typeOf(occurrence.cancel(account('alice'), NOW).error)).toBe('OccurrenceAlreadyCancelled');
    expect(recorded(occurrence)).toEqual(['OccurrenceCancelledEvent']);
  });

  it('is not cancelled once over by the clock (OccurrenceOver)', () => {
    const [occurrence] = schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00' }).data!;
    expect(occurrence.cancel(account('alice'), new Date('2027-03-10T10:59:00.000Z')).isSuccess()).toBe(true);
    const [over] = schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00' }).data!;
    expect(typeOf(over.cancel(account('alice'), new Date('2027-03-10T11:00:00.000Z')).error)).toBe('OccurrenceOver');
  });

  it('round-trips through its snapshot, recording nothing, and refuses corrupted data by throwing', () => {
    const [occurrence] = schedule({ start: '2027-03-10T10:00', end: '2027-03-10T12:00' }).data!;
    const snapshot = occurrence.toSnapshot();
    const rebuilt = ExperienceOccurrence.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(recorded(rebuilt)).toEqual([]);
    expect(() => ExperienceOccurrence.fromSnapshot({ ...snapshot, status: 'lost' as never })).toThrow();
    expect(() => ExperienceOccurrence.fromSnapshot({ ...snapshot, endsAt: snapshot.startsAt })).toThrow();
    expect(() => ExperienceOccurrence.fromSnapshot({ ...snapshot, status: 'cancelled' })).toThrow();
    expect(() => ExperienceOccurrence.fromSnapshot({ ...snapshot, capacity: 0 })).toThrow();
  });
});
