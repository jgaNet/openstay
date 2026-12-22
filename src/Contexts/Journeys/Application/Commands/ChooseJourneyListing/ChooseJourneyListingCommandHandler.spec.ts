import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { ChooseJourneyListingCommandEvent } from './ChooseJourneyListingCommandEvent';
import { ChooseJourneyListingCommandHandler } from './ChooseJourneyListingCommandHandler';

const STARTED = new Date('2027-06-01T10:00:00.000Z');
const NOW = new Date('2027-06-02T08:00:00.000Z');
const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

/** Listings as the port answers it: one published listing. */
const listings: IJourneyListings = {
  findListing: async id =>
    id === 'listing-1' ? { id, title: 'A house', city: 'Biarritz', capacity: 4, instantBooking: true } : null,
};

async function stored() {
  const journeys = new InMemoryJourneys();
  const journey = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: STARTED }).data as Journey;
  await journeys.save(journey);
  return { journeys, id: journey.id, handler: new ChooseJourneyListingCommandHandler(journeys, listings, () => NOW) };
}

describe('ChooseJourneyListingCommandHandler (ADR 195)', () => {
  it('chooses a listing Listings offers, saves it at the next version, and answers the revision, unchanged', async () => {
    const { journeys, id, handler } = await stored();

    const done = await handler.execute(
      ChooseJourneyListingCommandEvent.set({ journeyId: id, listingId: 'listing-1' }),
      context('owner-1'),
    );

    expect(done.data).toEqual({ id, revision: 1 });
    expect(journeys.kept.get(id)).toMatchObject({ listingId: 'listing-1', version: 2, changedAt: NOW.toISOString() });
  });

  it('refuses JourneyListingNotFound a listing Listings does not offer, and changes nothing', async () => {
    const { journeys, id, handler } = await stored();
    const refused = await handler.execute(
      ChooseJourneyListingCommandEvent.set({ journeyId: id, listingId: 'draft-1' }),
      context('owner-1'),
    );
    expect(typeOf(refused.error)).toBe('JourneyListingNotFound');
    expect(journeys.kept.get(id)).toMatchObject({ listingId: null, version: 1 });
  });

  it('refuses JourneyNotOpen on an abandoned journey, and answers NotFound to another account', async () => {
    const { journeys, id, handler } = await stored();
    const choose = ChooseJourneyListingCommandEvent.set({ journeyId: id, listingId: 'listing-1' });
    expect(typeOf((await handler.execute(choose, context('stranger-1'))).error)).toBe('NotFound');

    const journey = (await journeys.findById(id)) as Journey;
    journey.abandon({ by: 'owner-1', at: NOW });
    await journeys.save(journey);
    expect(typeOf((await handler.execute(choose, context('owner-1'))).error)).toBe('JourneyNotOpen');
  });
});
