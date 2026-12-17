import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import {
  AdministratorDecidedIntegrationEvent,
  ReportReversedIntegrationEvent,
  ReportUpheldIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { ExperienceReinstatedEvent } from '@Contexts/Experiences/Domain/Experience/ExperienceEvents';
import { InMemoryExperiences } from '@Contexts/Experiences/Infrastructure/InMemoryExperiences';

import { AccountClosedIntegrationEventHandler } from './AccountClosedIntegrationEventHandler';
import { ExperienceReinstatedHandler } from './ExperienceReinstatedHandler';
import { ReportReversedIntegrationEventHandler } from './ReportReversedIntegrationEventHandler';
import { ReportUpheldIntegrationEventHandler } from './ReportUpheldIntegrationEventHandler';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const clock = () => NOW;

/** A context without a unit of work: what a reaction publishes is told to the bus once it succeeded, and kept here. */
function contextKeeping(published: { constructor: { name: string }; payload: unknown }[]) {
  return {
    auth: {},
    afterCommit: (run: () => void) => run(),
    eventBus: { publish: (event: { constructor: { name: string }; payload: unknown }) => published.push(event) },
  } as unknown as ExecutionContext;
}

async function drafted(experiences: InMemoryExperiences, accountId: string, organisationId: string | null = null) {
  const experience = Experience.draft({
    by: { id: new Id(accountId), permission: organisationId ? 'owner' : null },
    organisationId,
    at: NOW,
  }).data!;
  await experiences.save(experience);
  return experience._id.value;
}

const upheld = (subjectId: string, kind: 'experience' | 'listing' = 'experience') =>
  ReportUpheldIntegrationEvent.set({ reportId: 'rep-1', kind, subjectId });

describe('ReportUpheldIntegrationEventHandler (Moderation → Experiences)', () => {
  it('suspends the experience upheld at the clock’s now, once: a fact delivered twice changes nothing the second time', async () => {
    const experiences = new InMemoryExperiences();
    const id = await drafted(experiences, 'alice');
    const published: { constructor: { name: string }; payload: unknown }[] = [];
    const handler = new ReportUpheldIntegrationEventHandler(experiences, clock);

    expect((await handler.execute(upheld(id), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)).toMatchObject({ status: 'draft', suspendedAt: NOW.toISOString(), version: 2 });
    expect(published.map(event => event.constructor.name)).toEqual(['ExperienceSuspendedEvent']);

    expect((await handler.execute(upheld(id), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)?.version).toBe(2);
    expect(published).toHaveLength(1);
  });

  it('leaves alone a report of another kind, and an experience it does not know', async () => {
    const experiences = new InMemoryExperiences();
    const id = await drafted(experiences, 'alice');
    const handler = new ReportUpheldIntegrationEventHandler(experiences, clock);
    const published: { constructor: { name: string }; payload: unknown }[] = [];

    expect((await handler.execute(upheld(id, 'listing'), contextKeeping(published))).isSuccess()).toBe(true);
    expect((await handler.execute(upheld('unknown'), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)).toMatchObject({ suspendedAt: null, version: 1 });
    expect(published).toEqual([]);
  });
});

describe('ReportReversedIntegrationEventHandler (Moderation → Experiences, ADR 154)', () => {
  const reversed = (subjectId: string, kind: 'experience' | 'listing' = 'experience') =>
    ReportReversedIntegrationEvent.set({ reportId: 'rep-1', kind, subjectId });

  it('shows again the experience an appeal reversed, once: a fact delivered twice changes nothing the second time', async () => {
    const experiences = new InMemoryExperiences();
    const id = await drafted(experiences, 'alice');
    const published: { constructor: { name: string }; payload: unknown }[] = [];
    await new ReportUpheldIntegrationEventHandler(experiences, clock).execute(upheld(id), contextKeeping(published));
    published.length = 0;
    const handler = new ReportReversedIntegrationEventHandler(experiences, clock);

    expect((await handler.execute(reversed(id), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)).toMatchObject({ status: 'draft', suspendedAt: null, version: 3 });
    expect(published.map(event => event.constructor.name)).toEqual(['ExperienceModerationSuspensionLiftedEvent']);
    expect(published[0].payload).toEqual({ experienceId: id, at: NOW.toISOString() });

    expect((await handler.execute(reversed(id), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)?.version).toBe(3);
    expect(published).toHaveLength(1);
  });

  it('leaves alone a reversal of another kind, an experience not suspended, and one it does not know', async () => {
    const experiences = new InMemoryExperiences();
    const id = await drafted(experiences, 'alice');
    const suspended = await drafted(experiences, 'bob');
    const published: { constructor: { name: string }; payload: unknown }[] = [];
    await new ReportUpheldIntegrationEventHandler(experiences, clock).execute(
      upheld(suspended),
      contextKeeping(published),
    );
    published.length = 0;
    const handler = new ReportReversedIntegrationEventHandler(experiences, clock);

    expect((await handler.execute(reversed(suspended, 'listing'), contextKeeping(published))).isSuccess()).toBe(true);
    expect((await handler.execute(reversed(id), contextKeeping(published))).isSuccess()).toBe(true);
    expect((await handler.execute(reversed('unknown'), contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(id)).toMatchObject({ suspendedAt: null, version: 1 });
    expect(experiences.kept.get(suspended)).toMatchObject({ suspendedAt: NOW.toISOString(), version: 2 });
    expect(published).toEqual([]);
  });
});

describe('AccountClosedIntegrationEventHandler (Accounts → Experiences)', () => {
  it('archives the experiences the account drafted for itself at the clock’s now, and leaves those of an organisation', async () => {
    const experiences = new InMemoryExperiences();
    const own = await drafted(experiences, 'alice');
    const another = await drafted(experiences, 'alice');
    const organisations = await drafted(experiences, 'alice', 'org-1');
    const someoneElses = await drafted(experiences, 'bob');
    const published: { constructor: { name: string }; payload: unknown }[] = [];
    const handler = new AccountClosedIntegrationEventHandler(experiences, clock);
    const closed = AccountClosedIntegrationEvent.set({ accountId: 'alice' });

    expect((await handler.execute(closed, contextKeeping(published))).isSuccess()).toBe(true);
    for (const id of [own, another]) {
      expect(experiences.kept.get(id)).toMatchObject({ status: 'archived', archivedAt: NOW.toISOString(), version: 2 });
    }
    for (const id of [organisations, someoneElses]) {
      expect(experiences.kept.get(id)).toMatchObject({ status: 'draft', version: 1 });
    }
    expect(published.map(event => event.constructor.name)).toEqual([
      'ExperienceArchivedEvent',
      'ExperienceArchivedEvent',
    ]);

    // Delivered again, it changes nothing.
    expect((await handler.execute(closed, contextKeeping(published))).isSuccess()).toBe(true);
    expect(experiences.kept.get(own)?.version).toBe(2);
    expect(published).toHaveLength(2);
  });
});

describe('ExperienceReinstatedHandler (Experiences → Backoffice)', () => {
  it('tells the audit log the decision, about the experience, with the administrator’s note and its time', async () => {
    const published: { constructor: { name: string }; payload: unknown }[] = [];
    const reinstated = ExperienceReinstatedEvent.set({
      experienceId: 'exp-1',
      note: 'Fixed',
      adminId: 'admin',
      at: NOW.toISOString(),
    });
    expect((await new ExperienceReinstatedHandler().execute(reinstated, contextKeeping(published))).isSuccess()).toBe(
      true,
    );
    expect(published).toHaveLength(1);
    expect(published[0]).toBeInstanceOf(AdministratorDecidedIntegrationEvent);
    expect(published[0].payload).toEqual({
      action: 'experience-reinstated',
      subjectId: 'exp-1',
      adminId: 'admin',
      note: 'Fixed',
      at: NOW.toISOString(),
    });
  });
});
