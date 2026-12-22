import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { StartBookingJourneyCommandEvent } from './StartBookingJourneyCommandEvent';
import { StartBookingJourneyCommandHandler } from './StartBookingJourneyCommandHandler';

const NOW = new Date('2027-06-01T10:00:00.000Z');
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

describe('StartBookingJourneyCommandHandler (ADR 195)', () => {
  it('starts the caller’s journey at the clock’s time, saved at version 1, and answers its id', async () => {
    const journeys = new InMemoryJourneys();
    const handler = new StartBookingJourneyCommandHandler(journeys, () => NOW);

    const done = await handler.execute(
      StartBookingJourneyCommandEvent.set({ place: { label: 'Biarritz' }, party: { adults: 2 } }),
      context('owner-1'),
    );

    const { id } = done.data as { id: string };
    expect(journeys.kept.get(id)).toMatchObject({
      ownerId: 'owner-1',
      kind: 'BookAccommodation',
      revision: 1,
      status: 'open',
      startedAt: NOW.toISOString(),
      version: 1,
    });
  });

  it('refuses a constraint by its rule and keeps nothing', async () => {
    const journeys = new InMemoryJourneys();
    const handler = new StartBookingJourneyCommandHandler(journeys, () => NOW);

    const done = await handler.execute(
      StartBookingJourneyCommandEvent.set({ budget: { amount: 100, currency: 'EUR', basis: 'week' } }),
      context('owner-1'),
    );

    expect(typeOf(done.error)).toBe('InvalidJourneyBudget');
    expect(journeys.kept.size).toBe(0);
  });

  it('refuses NotAllowed to nobody signed in', async () => {
    const handler = new StartBookingJourneyCommandHandler(new InMemoryJourneys(), () => NOW);
    expect(typeOf((await handler.execute(StartBookingJourneyCommandEvent.set({}), context())).error)).toBe(
      'NotAllowed',
    );
  });
});
