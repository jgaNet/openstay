import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { SetBestTimesCommandEvent } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandEvent';
import { SetBestTimesCommandHandler } from '@Contexts/Experiences/Application/Commands/SetBestTimes/SetBestTimesCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { SetOpeningHoursCommandEvent } from './SetOpeningHoursCommandEvent';
import { SetOpeningHoursCommandHandler } from './SetOpeningHoursCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const clock = () => NOW;
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function handlers(permissions: Record<string, Permission> = {}) {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const experience = Experience.draft({
    by: { id: new Id('alice'), permission: 'owner' },
    organisationId: 'org-1',
    at: NOW,
  }).data!;
  await experiences.save(experience);
  return {
    id: experience._id.value,
    experiences,
    hours: new SetOpeningHoursCommandHandler(experiences, organisers, clock),
    best: new SetBestTimesCommandHandler(experiences, organisers, clock),
  };
}

describe('SetOpeningHoursCommandHandler and SetBestTimesCommandHandler (the experience-catalog storm)', () => {
  it("sets, replaces and clears an organisation's experience's opening hours for its managers, never its viewers", async () => {
    const h = await handlers({ m: 'manager', v: 'viewer' });
    const set = (by: string, week: Record<string, { from: string; to: string }[]>, closedDates: string[] = []) =>
      h.hours.execute(SetOpeningHoursCommandEvent.set({ experienceId: h.id, week, closedDates }), context(by));

    expect((await set('m', { sun: [{ from: '10:00', to: '17:00' }] }, ['2027-12-25'])).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)?.openingHours).toMatchObject({
      week: { sun: [{ from: '10:00', to: '17:00' }], mon: [] },
      closedDates: ['2027-12-25'],
    });
    expect(typeOf((await set('v', {})).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf((await set('m', { sun: [{ from: '17:00', to: '10:00' }] })).error)).toBe('InvalidOpeningHours');
    expect(typeOf((await set('m', { sun: [] }, ['2027-13-01'])).error)).toBe('InvalidClosedDates');
    expect((await set('m', {})).isSuccess()).toBe(true);
    expect(h.experiences.kept.get(h.id)?.openingHours).toBeNull();
  });

  it('sets and clears the best times to visit, each value refused by its rule', async () => {
    const h = await handlers({ m: 'manager' });
    const set = (times: SetBestTimesCommandEvent['payload']['times'], by = 'm') =>
      h.best.execute(SetBestTimesCommandEvent.set({ experienceId: h.id, times }), context(by));

    expect((await set([{ months: [6, 7, 8], from: '18:00', to: '21:00', crowd: 'moderate' }])).data).toEqual({
      id: h.id,
    });
    expect(h.experiences.kept.get(h.id)?.bestTimes).toEqual([
      { months: [6, 7, 8], from: '18:00', to: '21:00', crowd: 'moderate' },
    ]);
    expect(typeOf((await set([{ from: '18:00', to: '21:00', crowd: 'packed' }])).error)).toBe('InvalidBestTimes');
    expect(typeOf((await set([], 'stranger')).error)).toBe('NotAnExperienceOrganiser');
    expect((await set([])).isSuccess()).toBe(true);
    expect(h.experiences.kept.get(h.id)?.bestTimes).toEqual([]);
  });
});
