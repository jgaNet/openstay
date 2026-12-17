import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { GetExperienceChecklistQueryHandler } from './GetExperienceChecklistQueryHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

const draft: ExperienceView = {
  id: 'exp-1',
  accountId: 'alice',
  organisationId: null,
  status: 'draft',
  defaultLanguage: null,
  language: null,
  title: null,
  description: null,
  translations: [],
  categories: [],
  location: null,
  access: null,
  openingHours: null,
  bestTimes: [],
  photos: [],
  price: null,
  draftedAt: NOW.toISOString(),
  publishedAt: null,
  unpublishedAt: null,
  archivedAt: null,
  suspendedAt: null,
};

const occurrence = { id: 'occ-1' } as OccurrenceView;
const asked: { now?: Date } = {};

function handler(
  stored: ExperienceView | null,
  next: OccurrenceView[] = [],
  permissions: Record<string, Permission> = {},
) {
  const queries = {
    findView: async () => stored,
    findNextOccurrences: async (_: string, now: Date) => {
      asked.now = now;
      return next;
    },
  } as unknown as IExperienceQueries;
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  return new GetExperienceChecklistQueryHandler(queries, organisers, () => NOW);
}

describe('GetExperienceChecklistQueryHandler (the experience-catalog storm)', () => {
  it('answers every step of a bare draft not done, and what publishing refuses, in the order it refuses it', async () => {
    const answered = await handler(draft).execute({ experienceId: 'exp-1' }, context('alice'));
    expect(answered.data).toEqual({
      experienceId: 'exp-1',
      status: 'draft',
      progress: { done: 0, total: 7 },
      steps: [
        { key: 'description', done: false, required: true },
        { key: 'location', done: false, required: true },
        { key: 'access', done: false, required: true },
        { key: 'price', done: false, required: true },
        { key: 'photos', done: false, required: false },
        { key: 'schedule', done: false, required: false },
        { key: 'translations', done: false, required: false },
      ],
      publishBlockers: [
        { code: 'ExperienceDescriptionMissing', message: expect.any(String) },
        { code: 'ExperienceLocationMissing', message: expect.any(String) },
        { code: 'ExperienceAccessMissing', message: expect.any(String) },
        { code: 'ExperiencePriceMissing', message: expect.any(String) },
      ],
    });
  });

  it('answers the steps done, with no blocker once the required ones are, and a schedule from occurrences not over by the clock', async () => {
    const complete: ExperienceView = {
      ...draft,
      defaultLanguage: 'fr',
      location: {
        latitude: 1,
        longitude: 1,
        address: 'Quai',
        city: 'La Rochelle',
        country: 'FR',
        timeZone: 'Europe/Paris',
      },
      access: { mode: 'free', bookingUrl: null },
      price: { free: true, indicative: true },
    };
    const required = await handler(complete).execute({ experienceId: 'exp-1' }, context('alice'));
    expect(required.data).toMatchObject({ progress: { done: 4, total: 7 }, publishBlockers: [] });

    const all = await handler(
      { ...complete, translations: ['en'], photos: [{ id: 'p', url: 'u', type: 'image/jpeg', size: 1, addedAt: '' }] },
      [occurrence],
    ).execute({ experienceId: 'exp-1' }, context('alice'));
    expect(all.data?.steps.every(step => step.done)).toBe(true);
    expect(asked.now).toEqual(NOW);

    const withBestTimes = await handler({
      ...complete,
      bestTimes: [{ months: null, from: '07:00', to: '09:00', crowd: 'quiet' }],
    }).execute({ experienceId: 'exp-1' }, context('alice'));
    expect(withBestTimes.data?.steps.find(step => step.key === 'schedule')?.done).toBe(true);
  });

  it('is read by the organiser side only, a viewer included; anyone else reads that there is none, nobody signed in is refused', async () => {
    const ours = { ...draft, organisationId: 'org-1' };
    const permissions: Record<string, Permission> = { vic: 'viewer' };
    expect((await handler(ours, [], permissions).execute({ experienceId: 'exp-1' }, context('vic'))).isSuccess()).toBe(
      true,
    );
    expect(
      typeOf((await handler(ours, [], permissions).execute({ experienceId: 'exp-1' }, context('alice'))).error),
    ).toBe('NotFound');
    expect(typeOf((await handler(draft).execute({ experienceId: 'exp-1' }, context('bob'))).error)).toBe('NotFound');
    expect(typeOf((await handler(null).execute({ experienceId: 'exp-1' }, context('alice'))).error)).toBe('NotFound');
    expect(typeOf((await handler(draft).execute({ experienceId: 'exp-1' }, context())).error)).toBe('NotAllowed');
  });
});
