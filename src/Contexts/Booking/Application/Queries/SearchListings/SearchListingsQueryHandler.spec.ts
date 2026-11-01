import { expect, jest } from '@jest/globals';

import { EventBus, ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as EventBus;
const context = new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId: '', role: Role.GUEST } });

const terms = (id: string, nightlyPrice: number): ListingTerms => ({
  id,
  hostId: 'host',
  title: `Place ${id}`,
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
  status: 'published',
});

/** A double that answers the listings it was given, in the order it was given them, and records the question. */
class ListingTermsDouble implements IListingTerms {
  asked: Array<{ city: string; guests: number }> = [];
  constructor(private readonly answer: ListingTerms[]) {}
  async publishedIn(city: string, guests: number): Promise<ListingTerms[]> {
    this.asked.push({ city, guests });
    return this.answer;
  }
}

describe('SearchListingsQueryHandler', () => {
  it('refuses a search that makes no sense, without asking the port', async () => {
    const port = new ListingTermsDouble([]);
    const handler = new SearchListingsQueryHandler(port);

    const result = await handler.handle({ city: 'Lisbon', checkIn: '2027-03-01' }, context);

    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('StayDatesIncomplete');
    expect(port.asked).toEqual([]);
  });

  it('asks for one guest when none is given, and answers the listings in the order the port gave', async () => {
    const port = new ListingTermsDouble([terms('cheap', 8000), terms('dear', 15000)]);
    const handler = new SearchListingsQueryHandler(port);

    const result = await handler.handle({ city: 'Lisbon' }, context);

    expect(port.asked).toEqual([{ city: 'Lisbon', guests: 1 }]);
    expect(result.isSuccess()).toBe(true);
    if (result.isSuccess()) expect(result.data.map(listing => listing.id)).toEqual(['cheap', 'dear']);
  });

  it('asks for the guests it was given, and answers each listing with its terms and its state', async () => {
    const port = new ListingTermsDouble([terms('a', 9000)]);
    const handler = new SearchListingsQueryHandler(port);

    const result = await handler.handle(
      { city: 'LISBON', checkIn: '2027-03-01', checkOut: '2027-03-03', guests: 3 },
      context,
    );

    expect(port.asked).toEqual([{ city: 'LISBON', guests: 3 }]);
    expect(result.isSuccess() && result.data).toEqual([
      {
        id: 'a',
        hostId: 'host',
        title: 'Place a',
        city: 'Lisbon',
        capacity: 4,
        nightlyPrice: 9000,
        cleaningFee: 0,
        cancellationPolicy: 'flexible',
        status: 'published',
      },
    ]);
  });

  it('answers an empty list when no listing is published there', async () => {
    const handler = new SearchListingsQueryHandler(new ListingTermsDouble([]));
    const result = await handler.handle({ city: 'Nowhere' }, context);
    expect(result.isSuccess() && result.data).toEqual([]);
  });
});
