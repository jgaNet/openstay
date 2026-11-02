import { ExecutionContext } from '@Architecture/Application';

import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { IListingTerms, ListingTerms, SearchPlace } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFilters, Stay } from '@Contexts/Booking/Domain/Search/Search';
import { SearchListingsQueryHandler } from './SearchListingsQueryHandler';

const NO_FILTERS: SearchFilters = { maxPrice: null, amenities: [], pets: false };

const context = {} as ExecutionContext;

function listing(id: string, overrides: Partial<ListingTerms> = {}): ListingTerms {
  return {
    id,
    hostId: 'host',
    organisationId: null,
    title: id,
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
    status: 'published',
    minNights: 1,
    maxNights: 365,
    touristTax: 0,
    houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    discounts: { weeklyPercent: 0, monthlyPercent: 0 },
    bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
    arrivalDays: {
      checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    },
    bookingMode: 'instant',
    nightlyPrices: [],
    ...overrides,
  };
}

/** Answers in the order it is given, as the port's contract says Listings answers: the handler must not reorder it. */
class FakeListingTerms implements IListingTerms {
  asked: { place: SearchPlace; guests: number; filters: SearchFilters }[] = [];
  constructor(private readonly answer: ListingTerms[]) {}
  async findPublished(place: SearchPlace, guests: number, filters: SearchFilters): Promise<ListingTerms[]> {
    this.asked.push({ place, guests, filters });
    return this.answer;
  }
  async findById(id: string): Promise<ListingTerms | null> {
    return this.answer.find(listing => listing.id === id) ?? null;
  }
  async findByHost(hostId: string): Promise<ListingTerms[]> {
    return this.answer.filter(listing => listing.hostId === hostId);
  }
}

class FakeCalendars implements IListingCalendars {
  asked: string[] = [];
  constructor(private readonly blocked: string[] = []) {}
  async canGiveEveryNight(listingId: string, _stay: Stay): Promise<boolean> {
    this.asked.push(listingId);
    return !this.blocked.includes(listingId);
  }
}

describe('SearchListingsQueryHandler', () => {
  it('asks the port for the city and the guests, defaulting to one guest', async () => {
    const terms = new FakeListingTerms([]);
    await new SearchListingsQueryHandler(terms, new FakeCalendars()).handle({ city: 'Lisbon' }, context);
    expect(terms.asked).toEqual([{ place: { city: 'Lisbon', area: null }, guests: 1, filters: NO_FILTERS }]);
  });

  it('keeps the order the port gives, even when the listings are not in id order', async () => {
    const answer = [listing('c'), listing('a'), listing('b')];
    const result = await new SearchListingsQueryHandler(new FakeListingTerms(answer), new FakeCalendars()).handle(
      { city: 'Lisbon' },
      context,
    );
    expect(result.isFailure()).toBe(false);
    if (result.isFailure()) return;
    expect(result.data.map(each => each.id)).toEqual(['c', 'a', 'b']);
  });

  it('keeps those whose calendar gives every night of the stay, in the same order', async () => {
    const terms = new FakeListingTerms([listing('x'), listing('y'), listing('z')]);
    const calendars = new FakeCalendars(['y']);
    const result = await new SearchListingsQueryHandler(terms, calendars).handle(
      { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-03', guests: 2 },
      context,
    );
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.map(each => each.id)).toEqual(['x', 'z']);
    expect(calendars.asked).toEqual(['x', 'y', 'z']);
  });

  it('asks no calendar when the search gives no stay', async () => {
    const calendars = new FakeCalendars(['x']);
    const result = await new SearchListingsQueryHandler(new FakeListingTerms([listing('x')]), calendars).handle(
      { city: 'Lisbon' },
      context,
    );
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.map(each => each.id)).toEqual(['x']);
    expect(calendars.asked).toEqual([]);
  });

  it('refuses a search that makes no sense as a failed Result, and asks the port nothing', async () => {
    const terms = new FakeListingTerms([listing('x')]);
    const result = await new SearchListingsQueryHandler(terms, new FakeCalendars()).handle(
      { city: 'Lisbon', checkIn: '2027-03-02', checkOut: '2027-03-02' },
      context,
    );
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('NoNight');
    expect(terms.asked).toEqual([]);
  });

  it('asks the port with the filters, and keeps the order the port gives when it narrows the listings', async () => {
    const terms = new FakeListingTerms([listing('c'), listing('a')]);
    const result = await new SearchListingsQueryHandler(terms, new FakeCalendars()).handle(
      { city: 'Lisbon', maxPrice: '12000', amenities: 'pool', pets: 'true' },
      context,
    );
    expect(terms.asked).toEqual([
      {
        place: { city: 'Lisbon', area: null },
        guests: 1,
        filters: { maxPrice: 12000, amenities: ['pool'], pets: true },
      },
    ]);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.map(each => each.id)).toEqual(['c', 'a']);
  });

  it('refuses a filter that makes no sense as a failed Result, and asks the port nothing', async () => {
    const terms = new FakeListingTerms([listing('x')]);
    const result = await new SearchListingsQueryHandler(terms, new FakeCalendars()).handle(
      { city: 'Lisbon', amenities: 'jacuzzi' },
      context,
    );
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('UnknownFilterAmenity');
    expect(terms.asked).toEqual([]);
  });
});
