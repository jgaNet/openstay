import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { AbandonJourneyCommandEvent } from './AbandonJourneyCommandEvent';
import { AbandonJourneyCommandHandler } from './AbandonJourneyCommandHandler';

const STARTED = new Date('2027-06-01T10:00:00.000Z');
const NOW = new Date('2027-06-03T18:00:00.000Z');
const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function stored() {
  const journeys = new InMemoryJourneys();
  const journey = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: STARTED }).data as Journey;
  await journeys.save(journey);
  return { journeys, id: journey.id, handler: new AbandonJourneyCommandHandler(journeys, () => NOW) };
}

describe('AbandonJourneyCommandHandler (ADR 195)', () => {
  it('abandons the owner’s journey at the clock’s time, then refuses JourneyNotOpen a second time', async () => {
    const { journeys, id, handler } = await stored();

    const first = await handler.execute(AbandonJourneyCommandEvent.set({ journeyId: id }), context('owner-1'));
    expect(first.data).toEqual({ id });
    expect(journeys.kept.get(id)).toMatchObject({ status: 'abandoned', changedAt: NOW.toISOString(), version: 2 });

    const second = await handler.execute(AbandonJourneyCommandEvent.set({ journeyId: id }), context('owner-1'));
    expect(typeOf(second.error)).toBe('JourneyNotOpen');
    expect(journeys.kept.get(id)?.version).toBe(2);
  });

  it('answers NotFound to another account', async () => {
    const { journeys, id, handler } = await stored();
    const done = await handler.execute(AbandonJourneyCommandEvent.set({ journeyId: id }), context('stranger-1'));
    expect(typeOf(done.error)).toBe('NotFound');
    expect(journeys.kept.get(id)?.status).toBe('open');
  });
});
