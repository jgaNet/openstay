import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';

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
  title: null,
  description: null,
  categories: [],
  location: null,
  access: null,
  draftedAt: '2026-12-16T10:00:00.000Z',
  publishedAt: null,
  ...change,
});

function handler(stored: ExperienceView | null, permissions: Record<string, Permission> = {}) {
  const queries = { findView: async () => stored } as unknown as IExperienceQueries;
  const organisers: IExperienceOrganisers = {
    permissionIn: async accountId => permissions[accountId] ?? null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
  };
  return new GetExperienceQueryHandler(queries, organisers);
}

describe('GetExperienceQueryHandler (the experience-catalog storm)', () => {
  it('answers a published experience to anyone, signed in or not', async () => {
    const instance = handler(view({ status: 'published' }));
    expect((await instance.execute({ experienceId: 'exp-1' }, context())).isSuccess()).toBe(true);
    expect((await instance.execute({ experienceId: 'exp-1' }, context('bob'))).isSuccess()).toBe(true);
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
});
