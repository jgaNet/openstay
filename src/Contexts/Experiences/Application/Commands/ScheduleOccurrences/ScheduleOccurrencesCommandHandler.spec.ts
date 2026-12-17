import { ExecutionContext } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { CancelOccurrenceCommandEvent } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandEvent';
import { CancelOccurrenceCommandHandler } from '@Contexts/Experiences/Application/Commands/CancelOccurrence/CancelOccurrenceCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { checkPlace } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { ExperienceOccurrence } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ExperienceOccurrence';
import { InMemoryExperienceOccurrences } from '@Contexts/Experiences/Infrastructure/InMemoryExperienceOccurrences';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { ScheduleOccurrencesCommandEvent } from './ScheduleOccurrencesCommandEvent';
import { ScheduleOccurrencesCommandHandler } from './ScheduleOccurrencesCommandHandler';

let now = new Date('2027-03-01T10:00:00.000Z');
const clock = () => now;
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** The handlers over one store of each, Accounts answering `permissions` (account → permission in org-1). */
async function handlers(permissions: Record<string, Permission> = {}, { placed = true } = {}) {
  now = new Date('2027-03-01T10:00:00.000Z');
  const experiences = new InMemoryExperiences();
  const occurrences = new InMemoryExperienceOccurrences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const alice = { id: new Id('alice'), permission: null };
  const experience = Experience.draft({ by: alice, organisationId: null, at: now }).data!;
  if (placed) {
    experience.locate(
      alice,
      checkPlace({
        latitude: 46.1591,
        longitude: -1.1517,
        address: 'Quai Duperré',
        city: 'La Rochelle',
        country: 'FR',
        timeZone: 'Europe/Paris',
      }).data!,
      now,
    );
  }
  await experiences.save(experience);
  return {
    experienceId: experience._id.value,
    experiences,
    occurrences,
    schedule: new ScheduleOccurrencesCommandHandler(experiences, occurrences, organisers, clock),
    cancel: new CancelOccurrenceCommandHandler(experiences, occurrences, organisers, clock),
  };
}

const weekly = { start: '2027-03-06T19:00', end: '2027-03-06T21:00', capacity: 30, repeatWeeklyUntil: '2027-03-27' };

describe('ScheduleOccurrencesCommandHandler and CancelOccurrenceCommandHandler (the experience-catalog storm)', () => {
  it('schedules every week of a schedule in the one command, by the clock, answering the ids the first first', async () => {
    const h = await handlers();
    const answered = await h.schedule.execute(
      ScheduleOccurrencesCommandEvent.set({ experienceId: h.experienceId, ...weekly }),
      context('alice'),
    );
    const ids = (answered.data as { ids: string[] }).ids;
    expect(ids).toHaveLength(4);
    expect([...h.occurrences.kept.values()].map(each => [each.id, each.start, each.capacity, each.version])).toEqual([
      [ids[0], '2027-03-06T19:00', 30, 1],
      [ids[1], '2027-03-13T19:00', 30, 1],
      [ids[2], '2027-03-20T19:00', 30, 1],
      [ids[3], '2027-03-27T19:00', 30, 1],
    ]);
  });

  it('refuses a stranger, an unplaced experience and an experience that does not exist, and saves nothing', async () => {
    const h = await handlers();
    const event = ScheduleOccurrencesCommandEvent.set({ experienceId: h.experienceId, ...weekly });
    expect(typeOf((await h.schedule.execute(event, context('bob'))).error)).toBe('NotAnExperienceOrganiser');
    const missing = ScheduleOccurrencesCommandEvent.set({ ...event.payload, experienceId: 'none' });
    expect(typeOf((await h.schedule.execute(missing, context('alice'))).error)).toBe('NotFound');

    const unplaced = await handlers({}, { placed: false });
    const onUnplaced = ScheduleOccurrencesCommandEvent.set({ experienceId: unplaced.experienceId, ...weekly });
    expect(typeOf((await unplaced.schedule.execute(onUnplaced, context('alice'))).error)).toBe(
      'ExperienceLocationMissing',
    );
    expect(h.occurrences.kept.size + unplaced.occurrences.kept.size).toBe(0);
  });

  it('returns the failed save of any occurrence, so that the transaction creates none of them', async () => {
    const h = await handlers();
    let saves = 0;
    const failing = {
      findById: async () => null,
      save: async (_: ExperienceOccurrence): Promise<IResult<undefined>> =>
        ++saves === 2 ? Result.fail(new Error('the store is down')) : Result.ok(undefined),
    };
    const handler = new ScheduleOccurrencesCommandHandler(
      h.experiences,
      failing,
      {
        permissionIn: async () => null,
        organisationIdsOf: async () => [],
        termsOf: async () => ({ current: null, accepted: null }),
        isAdministrator: async () => false,
      },
      clock,
    );
    const answered = await handler.execute(
      ScheduleOccurrencesCommandEvent.set({ experienceId: h.experienceId, ...weekly }),
      context('alice'),
    );
    // The failed Result rolls the base handler's transaction back: the first occurrence saved is not kept either.
    expect(answered.isFailure()).toBe(true);
    expect(saves).toBe(2);
  });

  it('cancels an occurrence by the clock for its organiser only; once, and not once it is over', async () => {
    const h = await handlers();
    const ids = (
      (
        await h.schedule.execute(
          ScheduleOccurrencesCommandEvent.set({ experienceId: h.experienceId, ...weekly }),
          context('alice'),
        )
      ).data as { ids: string[] }
    ).ids;
    const cancel = (id: string, by: string) =>
      h.cancel.execute(CancelOccurrenceCommandEvent.set({ occurrenceId: id }), context(by));

    expect(typeOf((await cancel(ids[1], 'bob')).error)).toBe('NotAnExperienceOrganiser');
    expect((await cancel(ids[1], 'alice')).data).toEqual({ id: ids[1] });
    expect(h.occurrences.kept.get(ids[1])).toMatchObject({ status: 'cancelled', cancelledAt: now.toISOString() });
    expect(typeOf((await cancel(ids[1], 'alice')).error)).toBe('OccurrenceAlreadyCancelled');
    expect(typeOf((await cancel('none', 'alice')).error)).toBe('NotFound');

    now = new Date('2027-03-06T20:00:00.000Z');
    expect(typeOf((await cancel(ids[0], 'alice')).error)).toBe('OccurrenceOver');
  });

  it('refuses to schedule or cancel the occurrences of an archived experience (ExperienceIsArchived), and changes nothing', async () => {
    const h = await handlers();
    const event = ScheduleOccurrencesCommandEvent.set({ experienceId: h.experienceId, ...weekly });
    const ids = ((await h.schedule.execute(event, context('alice'))).data as { ids: string[] }).ids;

    const experience = (await h.experiences.findById(h.experienceId))!;
    experience.archive({ id: new Id('alice'), permission: null }, now);
    await h.experiences.save(experience);

    expect(typeOf((await h.schedule.execute(event, context('alice'))).error)).toBe('ExperienceIsArchived');
    expect(typeOf((await h.schedule.execute(event, context('bob'))).error)).toBe('NotAnExperienceOrganiser');
    expect(
      typeOf(
        (await h.cancel.execute(CancelOccurrenceCommandEvent.set({ occurrenceId: ids[0] }), context('alice'))).error,
      ),
    ).toBe('ExperienceIsArchived');
    expect(h.occurrences.kept.size).toBe(4);
    expect(h.occurrences.kept.get(ids[0])).toMatchObject({ status: 'scheduled' });
  });
});
