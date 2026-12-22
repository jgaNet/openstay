import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { JourneyReading } from '@Contexts/Journeys/Application/JourneyReading';
import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { IJourneyStays } from '@Contexts/Journeys/Application/Ports/IJourneyStays';
import { GetMyJourneysQueryHandler } from '@Contexts/Journeys/Application/Queries/GetMyJourneys/GetMyJourneysQueryHandler';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { JourneyBooking } from '@Contexts/Journeys/Domain/Journey/ReadModels';
import { InMemoryJourneys } from '@Contexts/Journeys/Infrastructure/InMemoryJourneys';

import { GetJourneyQueryHandler } from './GetJourneyQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;
const typeOf = (error: unknown) => (error as { type?: string }).type;
const NOW = new Date('2027-06-05T10:00:00.000Z');

const listings: IJourneyListings = {
  findListing: async id =>
    id === 'listing-1' ? { id, title: 'A house', city: 'Biarritz', capacity: 4, instantBooking: true } : null,
};
/** Booking as the port answers it: owner-1's quote-1, and the bookings made by key, which a test adds. */
function stays(bookings: Map<string, JourneyBooking>): IJourneyStays {
  return {
    findQuote: async (id, travellerId) =>
      id === 'quote-1' && travellerId === 'owner-1'
        ? {
            id,
            listingId: 'listing-1',
            checkIn: '2027-07-10',
            checkOut: '2027-07-13',
            guests: 2,
            children: 0,
            total: 30000,
            currency: 'EUR',
            validUntil: '2027-06-05T10:30:00.000Z',
            digest: 'digest-1',
          }
        : null,
    findBooking: async (travellerId, key) => bookings.get(`${travellerId}/${key}`) ?? null,
    findBookingOfQuote: async (travellerId, quoteId) => bookings.get(`${travellerId}/quote:${quoteId}`) ?? null,
  };
}

async function stored() {
  const journeys = new InMemoryJourneys();
  const at = (day: number) => new Date(`2027-06-0${day}T10:00:00.000Z`);
  const first = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: at(1) }).data as Journey;
  const second = Journey.startBooking({ ownerId: 'owner-1', constraints: {}, at: at(2) }).data as Journey;
  const theirs = Journey.startBooking({ ownerId: 'other-1', constraints: {}, at: at(3) }).data as Journey;
  for (const journey of [first, second, theirs]) await journeys.save(journey);
  // The first changes last: it is listed first.
  const changed = (await journeys.findById(first.id)) as Journey;
  changed.changeConstraints({
    by: 'owner-1',
    changes: { party: { adults: 2 }, dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' } },
    at: at(4),
  });
  changed.noteQuote({ by: 'owner-1', quoteId: 'quote-1', quote: { listingId: 'listing-1' }, at: at(4) });
  await journeys.save(changed);
  const bookings = new Map<string, JourneyBooking>();
  const reading = new JourneyReading(listings, stays(bookings), () => NOW);
  return { journeys, reading, bookings, first: first.id, second: second.id, theirs: theirs.id };
}

describe('GetJourneyQueryHandler and GetMyJourneysQueryHandler (ADR 195)', () => {
  it('reads the owner’s journey, and answers NotFound for another account’s, as for none', async () => {
    const { journeys, reading, first, theirs } = await stored();
    const get = new GetJourneyQueryHandler(journeys, reading);

    const mine = await get.execute({ id: first }, context('owner-1'));
    expect(mine.data).toMatchObject({ id: first, revision: 2, status: 'open', kind: 'BookAccommodation' });
    expect(typeOf((await get.execute({ id: theirs }, context('owner-1'))).error)).toBe('NotFound');
    expect(typeOf((await get.execute({ id: 'nope' }, context('owner-1'))).error)).toBe('NotFound');
    expect(typeOf((await get.execute({ id: first }, context())).error)).toBe('NotAllowed');
  });

  it('reads the listing and the quote from their owners, and the next step, on the clock it is given', async () => {
    const { journeys, reading, first } = await stored();
    const read = await new GetJourneyQueryHandler(journeys, reading).execute({ id: first }, context('owner-1'));
    expect(read.data).toMatchObject({
      phase: 'approving',
      listing: { id: 'listing-1', available: true, title: 'A house' },
      quote: { id: 'quote-1', notedAtRevision: 2, current: true, expired: false },
      bookingKey: `journey:${first}:2`,
      booking: null,
      nextSteps: [{ kind: 'call', operation: 'RequestApproval' }],
    });

    const later = new JourneyReading(listings, stays(new Map()), () => new Date('2027-06-05T11:00:00.000Z'));
    const expired = await new GetJourneyQueryHandler(journeys, later).execute({ id: first }, context('owner-1'));
    expect(expired.data).toMatchObject({ phase: 'quoting', quote: { expired: true } });
  });

  it('finds the booking made with the journey’s key, at its revision or an earlier one', async () => {
    const { journeys, reading, bookings, first } = await stored();
    bookings.set(`owner-1/journey:${first}:1`, { id: 'booking-1', status: 'confirmed' });
    const read = await new GetJourneyQueryHandler(journeys, reading).execute({ id: first }, context('owner-1'));
    expect(read.data).toMatchObject({
      phase: 'booked',
      booking: { id: 'booking-1', status: 'confirmed', revision: 1 },
      nextSteps: [{ kind: 'ask' }],
    });

    bookings.set(`owner-1/journey:${first}:2`, { id: 'booking-2', status: 'confirmed' });
    const now = await new GetJourneyQueryHandler(journeys, reading).execute({ id: first }, context('owner-1'));
    expect(now.data).toMatchObject({
      booking: { id: 'booking-2', revision: 2 },
      nextSteps: [{ operation: 'GetBookingPayment', arguments: { bookingId: 'booking-2' } }],
    });
  });

  it('finds the booking made from the quote noted with no key, at the revision the quote was noted at', async () => {
    const { journeys, reading, bookings, first } = await stored();
    bookings.set('owner-1/quote:quote-1', { id: 'booking-3', status: 'requested' });
    const read = await new GetJourneyQueryHandler(journeys, reading).execute({ id: first }, context('owner-1'));
    expect(read.data).toMatchObject({
      phase: 'booked',
      booking: { id: 'booking-3', status: 'requested', revision: 2 },
      nextSteps: [{ operation: 'GetBooking', arguments: { bookingId: 'booking-3' } }],
    });
  });

  it('lists the caller’s own journeys, the latest changed first, each with its next step', async () => {
    const { journeys, reading, first, second } = await stored();
    const mine = await new GetMyJourneysQueryHandler(journeys, reading).execute({}, context('owner-1'));
    expect(mine.data?.map(journey => [journey.id, journey.phase])).toEqual([
      [first, 'approving'],
      [second, 'gathering'],
    ]);
  });
});
