import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { ReinstateExperienceCommandEvent } from './ReinstateExperienceCommandEvent';
import { ReinstateExperienceCommandHandler } from './ReinstateExperienceCommandHandler';

const SUSPENDED_AT = new Date('2026-12-17T10:00:00.000Z');
const NOW = new Date('2026-12-18T09:00:00.000Z');
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;
/** Experiences' approvals, never asked here: these commands are sent without one. */
const noApprovals: IApprovals = {
  use: async () => Result.ok(),
  giveBack: async () => Result.ok(),
  settle: async () => Result.ok(),
};

/** The handler over one store holding a draft of alice's moderation suspended; `admin` is the one administrator. */
async function setUp() {
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async () => null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async accountId => accountId === 'admin',
  };
  const experience = Experience.draft({
    by: { id: new Id('alice'), permission: null },
    organisationId: null,
    at: SUSPENDED_AT,
  }).data!;
  experience.suspendByModeration('rep-1', SUSPENDED_AT);
  await experiences.save(experience);
  const handler = new ReinstateExperienceCommandHandler(experiences, organisers, () => NOW, noApprovals);
  const event = (note = 'Fixed by its organiser') =>
    ReinstateExperienceCommandEvent.set({ experienceId: experience._id.value, note });
  return { id: experience._id.value, experiences, handler, event };
}

describe('ReinstateExperienceCommandHandler (the experience-catalog storm)', () => {
  it('reinstates an experience moderation suspended, at the clock’s now, for an administrator', async () => {
    const h = await setUp();
    const reinstated = await h.handler.execute(h.event(), context('admin'));
    expect(reinstated.data).toEqual({ id: h.id, status: 'draft' });
    expect(h.experiences.kept.get(h.id)).toMatchObject({ status: 'draft', suspendedAt: null, version: 2 });

    expect(typeOf((await h.handler.execute(h.event(), context('admin'))).error)).toBe(
      'ExperienceNotSuspendedByModeration',
    );
  });

  it('refuses anyone but an administrator before anything runs, and a note outside 1 to 500 characters by name', async () => {
    const h = await setUp();
    const guard = (
      h.handler as unknown as {
        guard: (event: ReinstateExperienceCommandEvent, context: ExecutionContext) => Promise<{ error?: unknown }>;
      }
    ).guard.bind(h.handler);
    expect(typeOf((await guard(h.event(), context('alice'))).error)).toBe('NotAllowed');
    expect(typeOf((await guard(h.event(), context())).error)).toBe('NotAllowed');
    expect((await guard(h.event(), context('admin'))).error).toBeUndefined();

    expect(typeOf((await h.handler.execute(h.event(''), context('admin'))).error)).toBe('InvalidReinstatementNote');
    expect(typeOf((await h.handler.execute(h.event('x'.repeat(501)), context('admin'))).error)).toBe(
      'InvalidReinstatementNote',
    );
    expect(
      typeOf(
        (
          await h.handler.execute(
            ReinstateExperienceCommandEvent.set({ experienceId: 'unknown', note: 'Fixed' }),
            context('admin'),
          )
        ).error,
      ),
    ).toBe('NotFound');
    expect(h.experiences.kept.get(h.id)?.version).toBe(1);
  });
});
