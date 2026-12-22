import { ITravelTimes } from '@Contexts/Booking/Application/Ports/ITravelTimes';
import { TravelTimesNotConfigured } from '@Contexts/Booking/Domain/Search/SearchExceptions';
import { SETTINGS } from '@SharedKernel/Domain/ListingSettings';
import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';

import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { ISuspendedHosts } from '@Contexts/Booking/Application/Ports/ISuspendedHosts';
import { IDemoHosts } from '@Contexts/Booking/Application/Ports/IDemoHosts';
import { IExchangeRates } from '@Contexts/Booking/Application/Ports/IExchangeRates';
import { IListingRatings, ListingRatingView } from '@Contexts/Booking/Application/Ports/IListingRatings';
import { IListingTerms, ListingTerms, SearchPlace } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFilters, Stay } from '@Contexts/Booking/Domain/Search/Search';
import { ITesters } from '@Contexts/Booking/Application/Ports/ITesters';
import { SearchListingsQueryHandler } from './SearchListingsQueryHandler';

const NO_FILTERS: SearchFilters = {
  currency: null,
  maxPrice: null,
  amenities: [],
  settings: [],
  pets: false,
  free: false,
  venues: false,
  eventType: null,
  instant: false,
  cancellation: null,
  verified: false,
  minRating: null,
  deals: false,
  writtenIn: null,
};

const context = { auth: {} } as ExecutionContext;

const clock = () => new Date('2026-06-01T12:00:00Z');

/** Gives no listing a rating: the search's own tests are about the order and the filters, not the ratings. */
/** Prices no stay: the search's own tests ask Pricing nothing unless they sort by price or look for deals. */
/** A server with no travel-time service: a search by journey is refused, every other search runs. */
const noTravelTimes: ITravelTimes = {
  minutesFrom: async () => Result.fail(new TravelTimesNotConfigured()),
};

const noStayPrices: IStayPrices = {
  linesOf: async () => Result.ok({ lines: [], nightlyPrices: [], promotionCode: null, touristTax: 0 }),
  cardFeeOf: async () => Result.ok(null),
  takeCodeUse: async () => Result.ok(undefined),
  giveBackCodeUse: async () => Result.ok(undefined),
};

const noRates: IExchangeRates = { rates: async () => ({}) };
const noRatings: IListingRatings = { findRatings: async () => new Map<string, ListingRatingView>() };

/** Marks no host as a demo account: the search's own tests are about the order and the filters, not the examples. */
/** Nobody is a test account (ADR 212). */
const noTesters = { testersAmong: async () => new Set<string>() } as unknown as ITesters;
const noDemoHosts: IDemoHosts = {
  isDemo: async () => false,
  demoAmong: async () => new Set<string>(),
  mark: async () => undefined,
  unmark: async () => undefined,
};

/** Suspends no host: the search's own tests are about the order and the filters, not the suspensions. */
const nobodySuspended: ISuspendedHosts = {
  isSuspended: async () => false,
  suspendedAmong: async () => new Set<string>(),
  suspend: async () => undefined,
  reinstate: async () => undefined,
};

/** Suspends the hosts it is given, and no one else. */
function suspending(...hostIds: string[]): ISuspendedHosts {
  const set = new Set(hostIds);
  return {
    isSuspended: async hostId => set.has(hostId),
    suspendedAmong: async hostIds => new Set(hostIds.filter(hostId => set.has(hostId))),
    suspend: async () => undefined,
    reinstate: async () => undefined,
  };
}

function listing(id: string, overrides: Partial<ListingTerms> = {}): ListingTerms {
  return {
    id,
    hostId: 'host',
    organisationId: null,
    title: id,
    description: '',
    language: 'en',
    defaultLanguage: 'en',
    country: 'FR',
    city: 'Lisbon',
    capacity: 2,
    nightlyPrice: 10000,
    free: false,
    freeMaxNights: null,
    freeCardRequired: false,
    venue: null,
    currency: 'EUR',
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
    status: 'published',
    minNights: 1,
    maxNights: 365,
    touristTax: 0,
    houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    settings: [],
    bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
    arrivalDays: {
      checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
    },
    bookingMode: 'instant',
    verified: false,
    verifiedAt: null,
    photos: [],
    location: null,
    ...overrides,
  };
}

/** Answers in the order it is given, as the port's contract says Listings answers: the handler must not reorder it. */
class FakeListingTerms implements IListingTerms {
  asked: { place: SearchPlace; guests: number; filters: SearchFilters }[] = [];
  constructor(private readonly answer: ListingTerms[]) {}
  async settingNames(): Promise<string[]> {
    return [...SETTINGS, 'lake-house'];
  }
  languages: (string | null)[] = [];
  async findPublished(
    place: SearchPlace,
    guests: number,
    filters: SearchFilters,
    language: string | null = null,
  ): Promise<ListingTerms[]> {
    this.asked.push({ place, guests, filters });
    this.languages.push(language);
    return this.answer;
  }
  async findById(id: string): Promise<ListingTerms | null> {
    return this.answer.find(listing => listing.id === id) ?? null;
  }
  async arrivalOf(): Promise<null> {
    return null;
  }
  async timeZoneOf(): Promise<null> {
    return null;
  }

  async findByHost(hostId: string): Promise<ListingTerms[]> {
    return this.answer.filter(listing => listing.hostId === hostId);
  }
}

class FakeCalendars implements IListingCalendars {
  asked: string[] = [];
  constructor(private readonly blocked: string[] = []) {}
  async canGiveEveryNight(listingId: string, _stay: Stay, _at: Date): Promise<boolean> {
    this.asked.push(listingId);
    return !this.blocked.includes(listingId);
  }
}

describe('SearchListingsQueryHandler', () => {
  it('asks the port for the city and the guests, defaulting to one guest', async () => {
    const terms = new FakeListingTerms([]);
    await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);
    expect(terms.asked).toEqual([
      { place: { city: 'Lisbon', area: null, region: null }, guests: 1, filters: NO_FILTERS },
    ]);
  });

  it('keeps the order the port gives, even when the listings are not in id order', async () => {
    const answer = [listing('c'), listing('a'), listing('b')];
    const result = await new SearchListingsQueryHandler(
      new FakeListingTerms(answer),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);
    expect(result.isFailure()).toBe(false);
    if (result.isFailure()) return;
    expect(result.data.listings.map(each => each.id)).toEqual(['c', 'a', 'b']);
  });

  it('keeps those whose calendar gives every night of the stay, in the same order', async () => {
    const terms = new FakeListingTerms([listing('x'), listing('y'), listing('z')]);
    const calendars = new FakeCalendars(['y']);
    const result = await new SearchListingsQueryHandler(
      terms,
      calendars,
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-03', guests: 2 }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['x', 'z']);
    expect(calendars.asked).toEqual(['x', 'y', 'z']);
  });

  it('asks no calendar when the search gives no stay', async () => {
    const calendars = new FakeCalendars(['x']);
    const result = await new SearchListingsQueryHandler(
      new FakeListingTerms([listing('x')]),
      calendars,
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['x']);
    expect(calendars.asked).toEqual([]);
  });

  it('refuses a search that makes no sense as a failed Result, and asks the port nothing', async () => {
    const terms = new FakeListingTerms([listing('x')]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', checkIn: '2027-03-02', checkOut: '2027-03-02' }, context);
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('NoNight');
    expect(terms.asked).toEqual([]);
  });

  it('asks the port with the filters, and keeps the order the port gives when it narrows the listings', async () => {
    const terms = new FakeListingTerms([listing('c'), listing('a')]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', maxPrice: '12000', amenities: 'pool', pets: 'true' }, context);
    expect(terms.asked).toEqual([
      {
        place: { city: 'Lisbon', area: null, region: null },
        guests: 1,
        filters: {
          currency: null,
          maxPrice: 12000,
          amenities: ['pool'],
          settings: [],
          pets: true,
          free: false,
          venues: false,
          eventType: null,
          instant: false,
          cancellation: null,
          verified: false,
          minRating: null,
          deals: false,
          writtenIn: null,
        },
      },
    ]);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['c', 'a']);
  });

  it('refuses a filter that makes no sense as a failed Result, and asks the port nothing', async () => {
    const terms = new FakeListingTerms([listing('x')]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', amenities: 'jacuzzi' }, context);
    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('UnknownFilterAmenity');
    expect(terms.asked).toEqual([]);
  });
});

describe('SearchListingsQueryHandler ratings', () => {
  it('shows each listing it finds with its rating as of the day, and keeps the order the port states', async () => {
    const terms = new FakeListingTerms([listing('b'), listing('a'), listing('c')]);
    const asked: { ids: string[]; today: string }[] = [];
    const ratings: IListingRatings = {
      findRatings: async (listingIds, today) => {
        asked.push({ ids: listingIds, today });
        return new Map<string, ListingRatingView>([
          ['a', { cleanliness: 4.3, accuracy: 4, communication: 5, overall: 4.4, count: 2 }],
        ]);
      },
    };

    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      ratings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);

    expect(asked).toEqual([{ ids: ['b', 'a', 'c'], today: '2026-06-01' }]);
    expect(result.isFailure()).toBe(false);
    expect(result.data?.listings.map(found => [found.id, found.rating])).toEqual([
      ['b', null],
      ['a', { cleanliness: 4.3, accuracy: 4, communication: 5, overall: 4.4, count: 2 }],
      ['c', null],
    ]);
  });
});

describe('SearchListingsQueryHandler sorting by rating', () => {
  const rating = (overall: number, count = 1): ListingRatingView => ({
    cleanliness: overall,
    accuracy: overall,
    communication: overall,
    overall,
    count,
  });

  /** Answers the ratings given, by listing id, whatever the day. */
  function ratingsOf(byId: Record<string, ListingRatingView>): IListingRatings {
    return { findRatings: async () => new Map(Object.entries(byId)) };
  }

  it('sorts by rating when asked: the highest overall first, the unrated last', async () => {
    const terms = new FakeListingTerms([listing('n'), listing('a'), listing('b'), listing('c')]);
    const ratings = ratingsOf({ a: rating(4.2), b: rating(4.9), c: rating(3.1) });
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      ratings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', sort: 'rating' }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.order).toBe('rating');
    expect(result.data.listings.map(each => each.id)).toEqual(['b', 'a', 'c', 'n']);
  });

  it('keeps the port order among listings with the same overall, and among the unrated', async () => {
    const terms = new FakeListingTerms([listing('u1'), listing('x'), listing('u2'), listing('y'), listing('z')]);
    const ratings = ratingsOf({ x: rating(4.5), y: rating(4.5), z: rating(4.5) });
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      ratings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', sort: 'rating' }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['x', 'y', 'z', 'u1', 'u2']);
  });

  it('keeps the port order when sorted by default, and says so', async () => {
    const terms = new FakeListingTerms([listing('n'), listing('a'), listing('b')]);
    const ratings = ratingsOf({ a: rating(4.2), b: rating(4.9) });
    for (const sort of [undefined, 'default']) {
      const result = await new SearchListingsQueryHandler(
        terms,
        new FakeCalendars(),
        ratings,
        clock,
        nobodySuspended,
        noRates,
        noDemoHosts,
        noStayPrices,
        noTravelTimes,
        noTesters,
      ).handle({ city: 'Lisbon', sort }, context);
      if (result.isFailure()) throw new Error('expected a result');
      expect(result.data.order).toBe('default');
      expect(result.data.listings.map(each => each.id)).toEqual(['n', 'a', 'b']);
    }
  });

  it('refuses an order that makes no sense as a failed Result, and asks the port nothing', async () => {
    const terms = new FakeListingTerms([listing('a'), listing('b')]);
    const ratings = ratingsOf({ a: rating(3), b: rating(5) });
    const handler = new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      ratings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    );

    const refused = await handler.handle({ city: 'Lisbon', sort: 'cheapest' }, context);
    expect(refused.isFailure()).toBe(true);
    if (refused.isFailure()) expect(refused.error.type).toBe('UnknownSort');
    expect(terms.asked).toEqual([]);
  });
});

describe('SearchListingsQueryHandler, with demo hosts', () => {
  const terms = () =>
    new FakeListingTerms([listing('a', { hostId: 'demo' }), listing('b'), listing('c', { hostId: 'demo' })]);
  const demoHosts: IDemoHosts = {
    ...noDemoHosts,
    demoAmong: async hostIds => new Set(hostIds.filter(hostId => hostId === 'demo')),
  };
  const search = (query: Record<string, unknown>) =>
    new SearchListingsQueryHandler(
      terms(),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      demoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', ...query }, context);

  it("leaves a demo host's listings out by default, and marks the others as no example", async () => {
    const result = await search({});
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => [each.id, each.example])).toEqual([['b', false]]);
  });

  it("finds only a demo host's listings with example=only, in the port's order, each marked as an example", async () => {
    const result = await search({ example: 'only' });
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => [each.id, each.example])).toEqual([
      ['a', true],
      ['c', true],
    ]);
  });

  it('refuses any other value of example by its rule', async () => {
    const result = await search({ example: 'yes' });
    expect(result.isFailure() && result.error.type).toBe('UnknownExampleFilter');
  });
});

describe('SearchListingsQueryHandler, with test accounts (ADR 212)', () => {
  const terms = () =>
    new FakeListingTerms([listing('a', { hostId: 'test-host' }), listing('b'), listing('c', { hostId: 'test-host' })]);
  const testers = {
    testersAmong: async (ids: string[]) => new Set(ids.filter(id => id === 'test-host' || id === 'tester')),
  } as unknown as ITesters;
  const search = (subjectId?: string) =>
    new SearchListingsQueryHandler(
      terms(),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      testers,
    ).handle({ city: 'Lisbon' }, { auth: subjectId ? { subjectId } : {} } as ExecutionContext);
  const ids = async (subjectId?: string) => {
    const result = await search(subjectId);
    if (result.isFailure()) throw new Error('expected a result');
    return result.data.listings.map(each => each.id);
  };

  it("leaves a test host's listings out for anyone not signed in and for an ordinary account", async () => {
    expect(await ids()).toEqual(['b']);
    expect(await ids('someone')).toEqual(['b']);
  });

  it('finds every listing, the test ones among them, for a test account, in the port\'s order', async () => {
    expect(await ids('tester')).toEqual(['a', 'b', 'c']);
  });
});

describe('SearchListingsQueryHandler, with suspended hosts', () => {
  it("leaves out the listings of a suspended host, and keeps the others in the port's order (request 66)", async () => {
    const terms = new FakeListingTerms([
      listing('a', { hostId: 'suspended' }),
      listing('b'),
      listing('c', { hostId: 'suspended' }),
      listing('d'),
    ]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      suspending('suspended'),
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['b', 'd']);
  });

  it('leaves a reinstated host out of nothing', async () => {
    const terms = new FakeListingTerms([listing('a', { hostId: 'back' })]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon' }, context);
    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['a']);
  });
});

describe('a search that asks for a display currency (feature 88)', () => {
  const rates = { GBP: 850_000, JPY: 160_000_000 };
  const someRates: IExchangeRates = { rates: async () => rates };

  it('shows each listing its nightly price in the currency asked, indicatively, and keeps the order and the listings', async () => {
    const terms = new FakeListingTerms([
      listing('a', { nightlyPrice: 12_345 }),
      listing('b', { nightlyPrice: 10_000 }),
    ]);
    const result = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      someRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', display: 'GBP' }, context);

    if (result.isFailure()) throw new Error('expected a result');
    expect(result.data.listings.map(each => each.id)).toEqual(['a', 'b']);
    expect(result.data.listings[0].indicative).toEqual({ currency: 'GBP', nightlyPrice: 10_493, rate: 0.85 });
    expect(result.data.listings[1].indicative).toEqual({ currency: 'GBP', nightlyPrice: 8_500, rate: 0.85 });
    expect(result.data.listings[0].nightlyPrice).toBe(12_345);
  });

  it("shows no indicative price when the currency asked is the listing's own, or when either has no rate", async () => {
    const terms = new FakeListingTerms([listing('a', { nightlyPrice: 12_345 })]);
    const same = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      someRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', display: 'EUR' }, context);
    const noRate = await new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      someRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', display: 'CHF' }, context);

    if (same.isFailure() || noRate.isFailure()) throw new Error('expected a result');
    expect(same.data.listings[0]).not.toHaveProperty('indicative');
    expect(noRate.data.listings[0]).not.toHaveProperty('indicative');
  });

  it('refuses a display that is not one of the four currencies, and asks for no rates then', async () => {
    const result = await new SearchListingsQueryHandler(
      new FakeListingTerms([listing('a')]),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      someRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', display: 'USD' }, context);
    expect(result.isFailure()).toBe(true);
  });
});

describe('SearchListingsQueryHandler, with the quick filters', () => {
  const found = [
    listing('instant-flexible', { bookingMode: 'instant', cancellationPolicy: 'flexible', verified: true }),
    listing('request-moderate', { bookingMode: 'request', cancellationPolicy: 'moderate', verified: true }),
    listing('instant-strict', { bookingMode: 'instant', cancellationPolicy: 'strict', verified: false }),
  ];
  const rated: IListingRatings = {
    findRatings: async () =>
      new Map<string, ListingRatingView>([
        ['instant-flexible', { cleanliness: 4.8, accuracy: 4.8, communication: 4.8, overall: 4.8, count: 3 }],
        ['request-moderate', { cleanliness: 4.2, accuracy: 4.2, communication: 4.2, overall: 4.2, count: 1 }],
      ]),
  };
  const search = (query: Record<string, unknown>) =>
    new SearchListingsQueryHandler(
      new FakeListingTerms(found),
      new FakeCalendars(),
      rated,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', ...query }, context);
  const ids = async (query: Record<string, unknown>) => (await search(query)).data?.listings.map(each => each.id);

  it('finds every listing with no quick filter', async () => {
    expect(await ids({})).toEqual(['instant-flexible', 'request-moderate', 'instant-strict']);
  });

  it('keeps only the listings booked at once with instant=true', async () => {
    expect(await ids({ instant: 'true' })).toEqual(['instant-flexible', 'instant-strict']);
    expect(await ids({ instant: 'false' })).toEqual(['instant-flexible', 'request-moderate', 'instant-strict']);
  });

  it('keeps the policies no stricter than the one asked', async () => {
    expect(await ids({ cancellation: 'flexible' })).toEqual(['instant-flexible']);
    expect(await ids({ cancellation: 'moderate' })).toEqual(['instant-flexible', 'request-moderate']);
  });

  it('keeps only the verified listings with verified=true', async () => {
    expect(await ids({ verified: 'true' })).toEqual(['instant-flexible', 'request-moderate']);
  });

  it('keeps the listings rated at least the lowest rating asked, never an unrated one, in the order found', async () => {
    expect(await ids({ minRating: '4.5' })).toEqual(['instant-flexible']);
    expect(await ids({ minRating: '4' })).toEqual(['instant-flexible', 'request-moderate']);
  });

  it('combines the filters: each one only removes listings', async () => {
    expect(await ids({ instant: 'true', verified: 'true', minRating: '4' })).toEqual(['instant-flexible']);
  });

  it.each([
    ['instant', 'yes', 'InvalidInstantFilter'],
    ['cancellation', 'strict', 'UnknownCancellationFilter'],
    ['verified', '1', 'InvalidVerifiedFilter'],
    ['minRating', '6', 'InvalidMinRating'],
    ['minRating', '0.5', 'InvalidMinRating'],
    ['minRating', 'good', 'InvalidMinRating'],
  ])('refuses %s=%s by its rule', async (name, value, rule) => {
    expect((await search({ [name]: value })).error?.type).toBe(rule);
  });
});

describe('SearchListingsQueryHandler, sorted by price or distance, and the deals (ADR 175)', () => {
  const found = [
    listing('dear', { nightlyPrice: 20000, location: { latitude: 38.72, longitude: -9.14, withinMetres: 0 } }),
    listing('cheap', {
      nightlyPrice: 8000,
      cleaningFee: 9000,
      location: { latitude: 38.9, longitude: -9.3, withinMetres: 0 },
    }),
    listing('mid', { nightlyPrice: 10000, location: null }),
  ];
  // Pricing states two nights at the listing's price, and a 10% discount for "dear" only.
  const pricing: IStayPrices = {
    ...noStayPrices,
    linesOf: async (listingId, nightlyPrice) =>
      Result.ok({
        lines: [
          { label: 'Nights', for: 'host', amount: nightlyPrice * 2 },
          ...(listingId === 'dear' ? [{ label: 'Weekly discount', for: 'host' as const, amount: -4000 }] : []),
        ],
        nightlyPrices: [],
        promotionCode: null,
        touristTax: 0,
      }),
  };
  const search = (query: Record<string, unknown>) =>
    new SearchListingsQueryHandler(
      new FakeListingTerms(found),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      pricing,
      noTravelTimes,
      noTesters,
    ).handle({ city: 'Lisbon', ...query }, context);
  const ids = async (query: Record<string, unknown>) => (await search(query)).data?.listings.map(each => each.id);
  const stay = { checkIn: '2026-07-01', checkOut: '2026-07-03' };

  it('sorts by the nightly price without dates, and says so', async () => {
    expect(await ids({ sort: 'price' })).toEqual(['cheap', 'mid', 'dear']);
    expect((await search({ sort: 'price' })).data?.order).toBe('price');
  });

  it("sorts by the whole stay's price with dates: the cleaning fee and the discounts count", async () => {
    // cheap: 16000 + 9000 = 25000; mid: 20000; dear: 40000 - 4000 = 36000.
    expect(await ids({ sort: 'price', ...stay })).toEqual(['mid', 'cheap', 'dear']);
  });

  it('keeps only the listings whose stay has a discount, and refuses deals without dates', async () => {
    expect(await ids({ deals: 'true', ...stay })).toEqual(['dear']);
    expect((await search({ deals: 'true' })).error?.type).toBe('DealsNeedDates');
    expect((await search({ deals: 'yes', ...stay })).error?.type).toBe('InvalidDealsFilter');
  });

  it('sorts by distance from the centre of the area, the listings with no place last; a city alone has no centre', async () => {
    const area = { south: '38.6', west: '-9.3', north: '38.8', east: '-9.0' };
    expect(await ids({ city: undefined, ...area, sort: 'distance' })).toEqual(['dear', 'cheap', 'mid']);
    expect((await search({ sort: 'distance' })).error?.type).toBe('DistanceNeedsAnArea');
  });
});

describe('SearchListingsQueryHandler, by the language a listing is written in (ADR 175)', () => {
  it('asks Listings in the language kept and keeps the listings answered in it; refuses a language that is no code', async () => {
    const terms = new FakeListingTerms([listing('english', { language: 'en' }), listing('french', { language: 'fr' })]);
    const handler = new SearchListingsQueryHandler(
      terms,
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    );
    const found = await handler.handle({ city: 'Lisbon', writtenIn: 'EN', acceptLanguage: 'fr' }, context);
    expect(found.data?.listings.map(each => each.id)).toEqual(['english']);
    expect(terms.languages.at(-1)).toBe('en');
    expect((await handler.handle({ city: 'Lisbon', writtenIn: 'english' }, context)).error?.type).toBe(
      'InvalidWrittenIn',
    );
  });
});

describe('SearchListingsQueryHandler, within a journey (ADR 175)', () => {
  const found = [
    listing('far', { location: { latitude: 38.9, longitude: -9.3, withinMetres: 0 } }),
    listing('near', { location: { latitude: 38.72, longitude: -9.14, withinMetres: 0 } }),
    listing('unplaced', { location: null }),
    listing('island', { location: { latitude: 39.5, longitude: -31.1, withinMetres: 0 } }),
  ];
  // The service answers 50 minutes to "far", 12 to "near", and no way at all to "island".
  const asked: { to: number; mode: string }[] = [];
  const journeys: { within: number; departAt: Date }[] = [];
  const travelTimes: ITravelTimes = {
    minutesFrom: async (_, to, { mode, within, departAt }) => {
      asked.push({ to: to.length, mode });
      journeys.push({ within, departAt });
      return Result.ok(to.map(point => (point.longitude < -30 ? null : point.latitude > 38.8 ? 50 : 12)));
    },
  };
  const search = (query: Record<string, unknown>, times: ITravelTimes = travelTimes) =>
    new SearchListingsQueryHandler(
      new FakeListingTerms(found),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      times,
      noTesters,
    ).handle(query, context);
  const journey = { travelFrom: '38.7,-9.1', travelMinutes: '30' };

  it('keeps the placed listings the journey reaches in time, each with its minutes, and asks the service for the placed ones only', async () => {
    asked.length = 0;
    const result = await search({ ...journey, travelMode: 'cycling' });
    expect(result.data?.listings.map(each => [each.id, each.travelMinutes])).toEqual([['near', 12]]);
    expect(asked).toEqual([{ to: 3, mode: 'cycling' }]);
  });

  it('sorts the quickest to reach first when sorted by distance, and drives by default', async () => {
    asked.length = 0;
    const result = await search({ ...journey, travelMinutes: '60', sort: 'distance' });
    expect(result.data?.listings.map(each => each.id)).toEqual(['near', 'far']);
    expect(asked[0].mode).toBe('driving');
  });

  it('times a journey within its minutes, leaving now without dates and on the morning of the arrival with them', async () => {
    journeys.length = 0;
    await search({ ...journey, travelMode: 'transit' });
    await search({ ...journey, checkIn: '2026-07-01', checkOut: '2026-07-03' });
    expect(journeys.map(each => each.within)).toEqual([30, 30]);
    expect(journeys[0].departAt).toEqual(clock());
    expect(journeys[1].departAt.toISOString()).toBe('2026-07-01T09:00:00.000Z');
  });

  it('refuses a journey given in part or out of range, and one this server has no service for', async () => {
    expect((await search({ travelFrom: '38.7,-9.1' })).error?.type).toBe('TravelPartial');
    expect((await search({ ...journey, travelFrom: 'Lisbon' })).error?.type).toBe('InvalidTravelFrom');
    expect((await search({ ...journey, travelMinutes: '241' })).error?.type).toBe('InvalidTravelMinutes');
    expect((await search({ ...journey, travelMode: 'train' })).error?.type).toBe('UnknownTravelMode');
    expect((await search({ ...journey, travelMode: 'transit' }, noTravelTimes)).error?.type).toBe(
      'TravelTimesNotConfigured',
    );
  });

  it('answers whether the minutes are estimated, what to check from the surroundings, and the way there on Google Maps', async () => {
    const result = await search({ ...journey, travelMode: 'cycling' });
    expect(result.data?.listings[0]).toMatchObject({
      travelEstimated: false,
      travelAdvice: [],
      travelDirections:
        'https://www.google.com/maps/dir/?api=1&origin=38.70000,-9.10000&destination=38.72000,-9.14000&travelmode=bicycling',
    });
  });
});

describe('SearchListingsQueryHandler, a journey by road with no road service (ADR 178)', () => {
  const search = (found: ListingTerms[], query: Record<string, unknown>) =>
    new SearchListingsQueryHandler(
      new FakeListingTerms(found),
      new FakeCalendars(),
      noRatings,
      clock,
      nobodySuspended,
      noRates,
      noDemoHosts,
      noStayPrices,
      noTravelTimes,
      noTesters,
    ).handle(query, context);
  const at = (id: string, latitude: number, settings: string[] = []) =>
    listing(id, { location: { latitude, longitude: -9.1, withinMetres: 0 }, settings });

  it('estimates the road from the distance, keeps what it reaches in time and says the minutes are estimated', async () => {
    // 4.4 km and 33 km north of the start.
    const result = await search([at('near', 38.74), at('far', 39.0)], { travelFrom: '38.7,-9.1', travelMinutes: '30' });
    expect(result.data?.listings.map(each => [each.id, each.travelMinutes, each.travelEstimated])).toEqual([
      ['near', 11, true],
    ]);
  });

  it('takes longer in the mountains and says what to check there', async () => {
    const result = await search([at('chalet', 38.74, ['mountains'])], { travelFrom: '38.7,-9.1', travelMinutes: '30' });
    expect(result.data?.listings.map(each => [each.travelMinutes, each.travelAdvice])).toEqual([[16, ['Mountains']]]);
  });

  it('still refuses a journey by train with no timetable', async () => {
    const result = await search([at('near', 38.74)], {
      travelFrom: '38.7,-9.1',
      travelMinutes: '30',
      travelMode: 'transit',
    });
    expect(result.error?.type).toBe('TravelTimesNotConfigured');
  });
});
