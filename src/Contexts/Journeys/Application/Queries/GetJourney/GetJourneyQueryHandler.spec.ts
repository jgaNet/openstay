import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { GetMyJourneysQueryHandler } from '@Contexts/Journeys/Application/Queries/GetMyJourneys/GetMyJourneysQueryHandler';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { GetJourneyQueryHandler } from './GetJourneyQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

async function stored() {
  const journeys = new InMemoryJourneys();
  const at = (day: number) => new Date(`2027-06-0${day}T10:00:00.000Z`);
  const first = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: at(1) }).data as Journey;
  const second = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: at(2) }).data as Journey;
  const theirs = Journey.startBooking({ ownerId: 'other-1', constraints: {}, at: at(3) }).data as Journey;
  for (const journey of [first, second, theirs]) await journeys.save(journey);
  // The first changes last: it is listed first.
  const changed = (await journeys.findById(first.id)) as Journey;
  changed.changeConstraints({ by: 'owner-1', changes: { party: { adults: 1 } }, at: at(4) });
  await journeys.save(changed);
  return { journeys, first: first.id, second: second.id, theirs: theirs.id };
}

describe('GetJourneyQueryHandler and GetMyJourneysQueryHandler (ADR 195)', () => {
  it('reads the owner’s journey, and answers NotFound for another account’s, as for none', async () => {
    const { journeys, first, theirs } = await stored();
    const get = new GetJourneyQueryHandler(journeys);

    const mine = await get.execute({ id: first }, context('owner-1'));
    expect(mine.data).toMatchObject({ id: first, revision: 2, status: 'open', kind: 'BookAccommodation' });
    expect(typeOf((await get.execute({ id: theirs }, context('owner-1'))).error)).toBe('NotFound');
    expect(typeOf((await get.execute({ id: 'nope' }, context('owner-1'))).error)).toBe('NotFound');
    expect(typeOf((await get.execute({ id: first }, context())).error)).toBe('NotAllowed');
  });

  it('lists the caller’s own journeys, the latest changed first', async () => {
    const { journeys, first, second } = await stored();
    const mine = await new GetMyJourneysQueryHandler(journeys).execute({}, context('owner-1'));
    expect(mine.data?.map(journey => journey.id)).toEqual([first, second]);
  });
});
