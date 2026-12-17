import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { GetExperienceOccurrencesQueryHandler } from './GetExperienceOccurrencesQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

const view = (change: Partial<ExperienceView>): ExperienceView => ({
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
  draftedAt: '2026-12-16T10:00:00.000Z',
  publishedAt: null,
  unpublishedAt: null,
  archivedAt: null,
  suspendedAt: null,
  ...change,
});

const cancelled: OccurrenceView = {
  id: 'occ-1',
  experienceId: 'exp-1',
  start: '2026-12-20T10:00',
  end: '2026-12-20T12:00',
  timeZone: 'Europe/Paris',
  startsAt: '2026-12-20T09:00:00.000Z',
  endsAt: '2026-12-20T11:00:00.000Z',
  capacity: 20,
  status: 'cancelled',
  cancelledAt: '2026-12-16T10:00:00.000Z',
};

function handler(stored: ExperienceView | null, permissions: Record<string, Permission> = {}) {
  const queries = {
    findView: async () => stored,
    findOccurrences: async () => [cancelled],
  } as unknown as IExperienceQueries;
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  return new GetExperienceOccurrencesQueryHandler(queries, organisers);
}

describe('GetExperienceOccurrencesQueryHandler (the experience-catalog storm)', () => {
  it("answers a published experience's occurrences to anyone, a cancelled one marked so", async () => {
    const answered = await handler(view({ status: 'published' })).execute({ experienceId: 'exp-1' }, context());
    expect(answered.data).toEqual([cancelled]);
  });

  it("answers a draft's occurrences to its organiser side only, and to anyone else that there is none", async () => {
    const own = handler(view({}));
    expect((await own.execute({ experienceId: 'exp-1' }, context('alice'))).isSuccess()).toBe(true);
    expect(typeOf((await own.execute({ experienceId: 'exp-1' }, context('bob'))).error)).toBe('NotFound');
    expect(typeOf((await own.execute({ experienceId: 'exp-1' }, context())).error)).toBe('NotFound');

    const organisation = handler(view({ organisationId: 'org-1' }), { v: 'viewer' });
    expect((await organisation.execute({ experienceId: 'exp-1' }, context('v'))).isSuccess()).toBe(true);
    expect(typeOf((await handler(null).execute({ experienceId: 'exp-1' }, context('alice'))).error)).toBe('NotFound');
  });
});
