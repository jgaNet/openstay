import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { PriceExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandEvent';
import { PriceExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PriceExperience/PriceExperienceCommandHandler';
import { PublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandEvent';
import { PublishExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/PublishExperience/PublishExperienceCommandHandler';
import { UnpublishExperienceCommandEvent } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandEvent';
import { UnpublishExperienceCommandHandler } from '@Contexts/Experiences/Application/Commands/UnpublishExperience/UnpublishExperienceCommandHandler';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { checkAccess, checkDescription, checkPlace } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { ArchiveExperienceCommandEvent } from './ArchiveExperienceCommandEvent';
import { ArchiveExperienceCommandHandler } from './ArchiveExperienceCommandHandler';

let now = new Date('2026-12-17T10:00:00.000Z');
const clock = () => now;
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

/** The handlers over one store holding a published experience of alice's. */
async function handlers() {
  now = new Date('2026-12-17T10:00:00.000Z');
  const experiences = new InMemoryExperiences();
  const organisers: IExperienceOrganisers = {
    permissionIn: async () => null,
    organisationIdsOf: async () => [],
    termsOf: async () => ({ current: null, accepted: null }),
    isAdministrator: async () => false,
  };
  const alice = { id: new Id('alice'), permission: null };
  const experience = Experience.draft({ by: alice, organisationId: null, at: now }).data!;
  experience.describe(
    alice,
    checkDescription({ defaultLanguage: 'fr', title: 'Kayak', description: 'Le port', categories: ['sport'] }).data!,
    now,
  );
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
  experience.setAccess(alice, checkAccess({ mode: 'free' }).data!, now);
  experience.price(alice, { free: true }, now);
  experience.publish(alice, { current: null, accepted: null }, now);
  await experiences.save(experience);
  const event = { experienceId: experience._id.value };
  return {
    id: experience._id.value,
    experiences,
    unpublish: (by: string) =>
      new UnpublishExperienceCommandHandler(experiences, organisers, clock).execute(
        UnpublishExperienceCommandEvent.set(event),
        context(by),
      ),
    publish: (by: string) =>
      new PublishExperienceCommandHandler(experiences, organisers, clock, noApprovals).execute(
        PublishExperienceCommandEvent.set(event),
        context(by),
      ),
    archive: (by: string) =>
      new ArchiveExperienceCommandHandler(experiences, organisers, clock, noApprovals).execute(
        ArchiveExperienceCommandEvent.set(event),
        context(by),
      ),
    price: (by: string) =>
      new PriceExperienceCommandHandler(experiences, organisers, clock).execute(
        PriceExperienceCommandEvent.set({ ...event, free: true }),
        context(by),
      ),
  };
}

describe('UnpublishExperienceCommandHandler and ArchiveExperienceCommandHandler (the experience-catalog storm)', () => {
  it('unpublishes a published experience at the clock’s now, and publishes it again, for its organiser only', async () => {
    const h = await handlers();
    expect(typeOf((await h.unpublish('bob')).error)).toBe('NotAnExperienceOrganiser');
    now = new Date('2026-12-18T09:00:00.000Z');
    expect((await h.unpublish('alice')).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)).toMatchObject({ status: 'unpublished', unpublishedAt: now.toISOString() });
    expect(typeOf((await h.unpublish('alice')).error)).toBe('ExperienceNotPublished');

    now = new Date('2026-12-19T09:00:00.000Z');
    expect((await h.publish('alice')).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)).toMatchObject({ status: 'published', publishedAt: now.toISOString() });
  });

  it('archives an experience at the clock’s now, for good: archiving, publishing or pricing it again is refused', async () => {
    const h = await handlers();
    expect(typeOf((await h.archive('bob')).error)).toBe('NotAnExperienceOrganiser');
    expect((await h.archive('alice')).data).toEqual({ id: h.id });
    expect(h.experiences.kept.get(h.id)).toMatchObject({ status: 'archived', archivedAt: now.toISOString() });
    const version = h.experiences.kept.get(h.id)?.version;

    for (const refused of [h.archive, h.publish, h.unpublish, h.price]) {
      expect(typeOf((await refused('alice')).error)).toBe('ExperienceIsArchived');
    }
    expect(h.experiences.kept.get(h.id)?.version).toBe(version);
    expect(typeOf((await h.archive('')).error)).toBe('NotAllowed');
  });
});
