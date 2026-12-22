import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { JourneyQuote } from '@Contexts/Journeys/Domain/Journey/ReadModels';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { NoteJourneyQuoteCommandEvent } from './NoteJourneyQuoteCommandEvent';
import { NoteJourneyQuoteCommandHandler } from './NoteJourneyQuoteCommandHandler';

const STARTED = new Date('2027-06-01T10:00:00.000Z');
const NOW = new Date('2027-06-02T08:00:00.000Z');
const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;

const quote = (id: string, listingId: string): JourneyQuote => ({
  id,
  listingId,
  checkIn: '2027-07-10',
  checkOut: '2027-07-13',
  guests: 2,
  children: 0,
  total: 30000,
  currency: 'EUR',
  validUntil: '2027-06-02T08:30:00.000Z',
  digest: `digest-${id}`,
});
/** Booking as the port answers it: owner-1 was given quote-1 and quote-2, another traveller quote-3. */
const given: Record<string, { travellerId: string; quote: JourneyQuote }> = {
  'quote-1': { travellerId: 'owner-1', quote: quote('quote-1', 'listing-1') },
  'quote-2': { travellerId: 'owner-1', quote: quote('quote-2', 'listing-2') },
  'quote-3': { travellerId: 'other-1', quote: quote('quote-3', 'listing-1') },
};
const stays: IJourneyStays = {
  findQuote: async (id, travellerId) => (given[id]?.travellerId === travellerId ? given[id].quote : null),
  findBooking: async () => null,
  findBookingOfQuote: async () => null,
};

async function stored() {
  const journeys = new InMemoryJourneys();
  const journey = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: STARTED }).data as Journey;
  journey.chooseListing({ by: 'owner-1', listingId: 'listing-1', available: true, at: STARTED });
  await journeys.save(journey);
  return { journeys, id: journey.id, handler: new NoteJourneyQuoteCommandHandler(journeys, stays, () => NOW) };
}

describe('NoteJourneyQuoteCommandHandler (ADR 195)', () => {
  it('notes the caller’s quote of the listing chosen at the current revision, and answers the revision, unchanged', async () => {
    const { journeys, id, handler } = await stored();

    const done = await handler.execute(
      NoteJourneyQuoteCommandEvent.set({ journeyId: id, quoteId: 'quote-1' }),
      context('owner-1'),
    );

    expect(done.data).toEqual({ id, revision: 1 });
    expect(journeys.kept.get(id)).toMatchObject({ quote: { id: 'quote-1', revision: 1 }, version: 2 });
  });

  it('refuses JourneyQuoteNotFound another traveller’s quote, as one that is not there', async () => {
    const { journeys, id, handler } = await stored();
    for (const quoteId of ['quote-3', 'nope']) {
      const refused = await handler.execute(
        NoteJourneyQuoteCommandEvent.set({ journeyId: id, quoteId }),
        context('owner-1'),
      );
      expect(typeOf(refused.error)).toBe('JourneyQuoteNotFound');
    }
    expect(journeys.kept.get(id)).toMatchObject({ quote: null, version: 1 });
  });

  it('refuses JourneyQuoteNotForListing a quote of another listing than the one chosen', async () => {
    const { id, handler } = await stored();
    const refused = await handler.execute(
      NoteJourneyQuoteCommandEvent.set({ journeyId: id, quoteId: 'quote-2' }),
      context('owner-1'),
    );
    expect(typeOf(refused.error)).toBe('JourneyQuoteNotForListing');
  });

  it('refuses JourneyNotOpen on an abandoned journey, and answers NotFound to another account', async () => {
    const { journeys, id, handler } = await stored();
    const note = NoteJourneyQuoteCommandEvent.set({ journeyId: id, quoteId: 'quote-1' });
    expect(typeOf((await handler.execute(note, context('stranger-1'))).error)).toBe('NotFound');

    const journey = (await journeys.findById(id)) as Journey;
    journey.abandon({ by: 'owner-1', at: NOW });
    await journeys.save(journey);
    expect(typeOf((await handler.execute(note, context('owner-1'))).error)).toBe('JourneyNotOpen');
  });
});
