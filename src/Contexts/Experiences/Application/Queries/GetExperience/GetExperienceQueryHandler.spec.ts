import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

import { bindingOfView, digestOfExperience } from '@Contexts/Experiences/Domain/Experience/ExperienceDigest';

import { GetExperienceQueryHandler } from './GetExperienceQueryHandler';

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

const NOW = new Date('2026-12-16T10:00:00.000Z');
const next: OccurrenceView = {
  id: 'occ-1',
  experienceId: 'exp-1',
  start: '2026-12-20T10:00',
  end: '2026-12-20T12:00',
  timeZone: 'Europe/Paris',
  startsAt: '2026-12-20T09:00:00.000Z',
  endsAt: '2026-12-20T11:00:00.000Z',
  capacity: null,
  status: 'scheduled',
  cancelledAt: null,
};
const asked: { now?: Date; limit?: number } = {};

function handler(stored: ExperienceView | null, permissions: Record<string, Permission> = {}) {
  const queries = {
    findView: async () => stored,
    findNextOccurrences: async (_: string, now: Date, limit: number) => {
      Object.assign(asked, { now, limit });
      return [next];
    },
  } as unknown as IExperienceQueries;
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async accountId => accountId === 'admin',
  };
  return new GetExperienceQueryHandler(queries, organisers, () => NOW);
}

describe('GetExperienceQueryHandler (the experience-catalog storm)', () => {
  it('answers a published experience to anyone, signed in or not', async () => {
    const instance = handler(view({ status: 'published' }));
    expect((await instance.execute({ experienceId: 'exp-1' }, context())).isSuccess()).toBe(true);
    expect((await instance.execute({ experienceId: 'exp-1' }, context('bob'))).isSuccess()).toBe(true);
  });

  it('answers its next occurrences not over by the clock, five at most', async () => {
    const answered = await handler(view({ status: 'published' })).execute({ experienceId: 'exp-1' }, context());
    expect(answered.data).toMatchObject({ id: 'exp-1', nextOccurrences: [next] });
    expect(asked).toEqual({ now: NOW, limit: 5 });
  });

  it('answers a draft of an account to that account only, and to anyone else that there is none', async () => {
    const instance = handler(view({}));
    expect((await instance.execute({ experienceId: 'exp-1' }, context('alice'))).isSuccess()).toBe(true);
    expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context('bob'))).error)).toBe('NotFound');
    expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context())).error)).toBe('NotFound');
    expect(typeOf((await handler(null).execute({ experienceId: 'exp-1' }, context('alice'))).error)).toBe('NotFound');
  });

  it('answers a draft of an organisation to its owner, managers and viewers, as Accounts says it now', async () => {
    const instance = handler(view({ organisationId: 'org-1' }), { o: 'owner', m: 'manager', v: 'viewer' });
    for (const id of ['o', 'm', 'v']) {
      expect((await instance.execute({ experienceId: 'exp-1' }, context(id))).isSuccess()).toBe(true);
    }
    // The account that drafted it, no longer a member, reads it no more.
    expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context('alice'))).error)).toBe('NotFound');
  });

  it('answers an unpublished or an archived experience to its organiser side only, and to anyone else that there is none', async () => {
    for (const status of ['unpublished', 'archived'] as const) {
      const instance = handler(view({ status }));
      expect((await instance.execute({ experienceId: 'exp-1' }, context('alice'))).isSuccess()).toBe(true);
      expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context('bob'))).error)).toBe('NotFound');
      expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context())).error)).toBe('NotFound');
    }
  });

  it('answers an experience moderation suspended to its organiser side and the administrators only, whatever its status', async () => {
    const instance = handler(view({ status: 'published', suspendedAt: '2026-12-16T09:00:00.000Z' }));
    expect((await instance.execute({ experienceId: 'exp-1' }, context('alice'))).isSuccess()).toBe(true);
    expect((await instance.execute({ experienceId: 'exp-1' }, context('admin'))).data).toMatchObject({
      suspendedAt: '2026-12-16T09:00:00.000Z',
    });
    expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context('bob'))).error)).toBe('NotFound');
    expect(typeOf((await instance.execute({ experienceId: 'exp-1' }, context())).error)).toBe('NotFound');
    // An administrator reads no draft that is not suspended.
    expect(typeOf((await handler(view({})).execute({ experienceId: 'exp-1' }, context('admin'))).error)).toBe(
      'NotFound',
    );
  });

  it('answers the digest of the experience in its own language, whichever language it is read in', async () => {
    const own = view({
      status: 'published',
      defaultLanguage: 'fr',
      language: 'fr',
      title: 'Balade',
      description: 'Au port',
    });
    const english = { ...own, language: 'en', title: 'A walk', description: 'By the harbour', translations: ['en'] };
    const ownWithTranslation = { ...own, translations: ['en'] };
    const queries = {
      findView: async (_: string, language: string | null) => (language === 'en' ? english : ownWithTranslation),
      findNextOccurrences: async () => [],
    } as unknown as IExperienceQueries;
    const organisers: IExperienceOrganisers = {
      permissionIn: async () => null,
      organisationIdsOf: async () => [],
      termsOf: async () => ({ current: null, accepted: null }),
      isAdministrator: async () => false,
    };
    const instance = new GetExperienceQueryHandler(queries, organisers, () => NOW);
    const expected = digestOfExperience(bindingOfView(ownWithTranslation));
    expect((await instance.execute({ experienceId: 'exp-1', acceptLanguage: 'en' }, context())).data).toMatchObject({
      title: 'A walk',
      digest: expected,
    });
    expect((await instance.execute({ experienceId: 'exp-1' }, context())).data).toMatchObject({ digest: expected });
  });
});
