import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { ChangeJourneyConstraintsCommandEvent } from './ChangeJourneyConstraintsCommandEvent';
import { ChangeJourneyConstraintsCommandHandler } from './ChangeJourneyConstraintsCommandHandler';

const STARTED = new Date('2027-06-01T10:00:00.000Z');
const NOW = new Date('2027-06-02T08:00:00.000Z');
const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function stored() {
  const journeys = new InMemoryJourneys();
  const journey = Journey.startBooking({ ownerId: 'owner-1', constraints: { party: { adults: 2 } }, at: STARTED })
    .data as Journey;
  await journeys.save(journey);
  return { journeys, id: journey.id, handler: new ChangeJourneyConstraintsCommandHandler(journeys, () => NOW) };
}

describe('ChangeJourneyConstraintsCommandHandler (ADR 195)', () => {
  it('changes the owner’s journey, raises its revision, saves it at the next version, and answers the revision', async () => {
    const { journeys, id, handler } = await stored();

    const done = await handler.execute(
      ChangeJourneyConstraintsCommandEvent.set({
        journeyId: id,
        changes: { dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' } },
      }),
      context('owner-1'),
    );

    expect(done.data).toEqual({ id, revision: 2 });
    expect(journeys.kept.get(id)).toMatchObject({
      revision: 2,
      changedAt: NOW.toISOString(),
      version: 2,
      constraints: { party: { adults: 2, children: 0 }, dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' } },
    });
  });

  it('answers NotFound to another account and for a journey that is not there, and changes nothing', async () => {
    const { journeys, id, handler } = await stored();
    const change = { party: null };

    const stranger = await handler.execute(
      ChangeJourneyConstraintsCommandEvent.set({ journeyId: id, changes: change }),
      context('stranger-1'),
    );
    const missing = await handler.execute(
      ChangeJourneyConstraintsCommandEvent.set({ journeyId: 'nope', changes: change }),
      context('owner-1'),
    );

    expect(typeOf(stranger.error)).toBe('NotFound');
    expect(typeOf(missing.error)).toBe('NotFound');
    expect(journeys.kept.get(id)).toMatchObject({ revision: 1, version: 1 });
  });
});
