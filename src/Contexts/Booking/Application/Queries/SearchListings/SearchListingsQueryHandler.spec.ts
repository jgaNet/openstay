import { expect, jest } from '@jest/globals';

import { EventBus, ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';
import { IListingTerms, ListingFilters, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as EventBus;
const context = new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId: '', role: Role.GUEST } });

const terms = (
  id: string,
  nightlyPrice: number,
  limits: { minNights?: number; maxNights?: number } = {},
): ListingTerms => ({
  id,
  hostId: 'host',
  organisationId: undefined,
  title: `Place ${id}`,
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  status: 'published',
  minNights: limits.minNights ?? 1,
  maxNights: limits.maxNights ?? 365,
  touristTax: 0,
  bookingMode: 'instant',
  discounts: { weeklyPercent: 0, monthlyPercent: 0 },
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY },
});

/** Listings as a double: it answers the listings it was given, in the order it was given them, and records the question. */
const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const NO_FILTERS: ListingFilters = { amenities: [], pets: false };

class ListingTermsDouble implements IListingTerms {
  asked: Array<{ city: string; guests: number; filters: ListingFilters }> = [];
  constructor(private readonly answer: ListingTerms[]) {}
  async publishedIn(city: string, guests: number, filters: ListingFilters): Promise<ListingTerms[]> {
    this.asked.push({ city, guests, filters });
    return this.answer;
  }
  async visibleTo(): Promise<ListingTerms | undefined> {
    return undefined;
  }
  async hostedBy(): Promise<ListingTerms[]> {
    return [];
  }
  async visibleNightlyPrices(): Promise<undefined> {
    return undefined;
  }
}

/** The calendar as a double: the nights each listing has blocked, asked for by the stay's range. */
class CalendarDouble implements IListingCalendarQueries {
  async occupancyOf(): Promise<[]> {
    return [];
  }
  asked: Array<{ ids: string[]; from: string; to: string }> = [];
  constructor(private readonly blocked: Record<string, string[]> = {}) {}
  async blockedNights(listingId: string, from: string, to: string): Promise<string[]> {
    return (this.blocked[listingId] ?? []).filter(night => night >= from && night < to);
  }
  async listingsWithBlockedNights(listingIds: string[], from: string, to: string): Promise<string[]> {
    this.asked.push({ ids: listingIds, from, to });
    return listingIds.filter(id => (this.blocked[id] ?? []).some(night => night >= from && night < to));
  }
}

const handlerWith = (port: IListingTerms, calendar = new CalendarDouble()) =>
  new SearchListingsQueryHandler(port, calendar);

describe('SearchListingsQueryHandler', () => {
  it('refuses a search that makes no sense, without asking the port', async () => {
    const port = new ListingTermsDouble([]);

    const result = await handlerWith(port).handle({ city: 'Lisbon', checkIn: '2027-03-01' }, context);

    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('StayDatesIncomplete');
    expect(port.asked).toEqual([]);
  });

  it('asks for one guest when none is given, and answers the listings in the order the port gave', async () => {
    const port = new ListingTermsDouble([terms('cheap', 8000), terms('dear', 15000)]);

    const result = await handlerWith(port).handle({ city: 'Lisbon' }, context);

    expect(port.asked).toEqual([{ city: 'Lisbon', guests: 1, filters: NO_FILTERS }]);
    expect(result.isSuccess()).toBe(true);
    if (result.isSuccess()) expect(result.data.map(listing => listing.id)).toEqual(['cheap', 'dear']);
  });

  it('asks for the guests it was given, and answers each listing with its terms and its state', async () => {
    const port = new ListingTermsDouble([terms('a', 9000)]);

    const result = await handlerWith(port).handle(
      { city: 'LISBON', checkIn: '2027-03-01', checkOut: '2027-03-03', guests: 3 },
      context,
    );

    expect(port.asked).toEqual([{ city: 'LISBON', guests: 3, filters: NO_FILTERS }]);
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
    const result = await handlerWith(new ListingTermsDouble([])).handle({ city: 'Nowhere' }, context);
    expect(result.isSuccess() && result.data).toEqual([]);
  });

  it('does not find a listing for a stay shorter than its minimum, or longer than its maximum', async () => {
    const port = new ListingTermsDouble([
      terms('long-only', 9000, { minNights: 3, maxNights: 10 }),
      terms('short-only', 9000, { minNights: 1, maxNights: 1 }),
      terms('any', 9000),
    ]);

    const result = await handlerWith(port).handle(
      { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-03' },
      context,
    );

    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['any']);
  });

  it('does not find a listing with a blocked night in the stay, and keeps one blocked only after check-out', async () => {
    const port = new ListingTermsDouble([terms('blocked', 9000), terms('after-checkout', 9000), terms('free', 9000)]);
    const calendar = new CalendarDouble({
      blocked: ['2027-03-02'],
      'after-checkout': ['2027-03-03'],
    });

    const result = await handlerWith(port, calendar).handle(
      { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-03' },
      context,
    );

    expect(calendar.asked).toEqual([
      { ids: ['blocked', 'after-checkout', 'free'], from: '2027-03-01', to: '2027-03-03' },
    ]);
    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['after-checkout', 'free']);
  });

  it('applies neither the limits nor the calendar when no stay is searched', async () => {
    const port = new ListingTermsDouble([terms('tight', 9000, { minNights: 5, maxNights: 6 })]);
    const calendar = new CalendarDouble({ tight: ['2027-03-02'] });

    const result = await handlerWith(port, calendar).handle({ city: 'Lisbon' }, context);

    expect(calendar.asked).toEqual([]);
    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['tight']);
  });

  it('asks the port for the filters it was given, and answers what the port answers, in its order', async () => {
    const port = new ListingTermsDouble([terms('cheap', 8000), terms('dear', 9000)]);

    const result = await handlerWith(port).handle(
      { city: 'Lisbon', maxPrice: '9000', amenities: 'wifi,kitchen', pets: 'true' },
      context,
    );

    expect(port.asked).toEqual([
      { city: 'Lisbon', guests: 1, filters: { maxNightlyPrice: 9000, amenities: ['wifi', 'kitchen'], pets: true } },
    ]);
    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['cheap', 'dear']);
  });

  it('refuses a filter that makes no sense, with the rule, without asking the port', async () => {
    const port = new ListingTermsDouble([terms('a', 9000)]);

    const result = await handlerWith(port).handle({ city: 'Lisbon', maxPrice: '-1' }, context);

    expect(result.isFailure()).toBe(true);
    if (result.isFailure()) expect(result.error.type).toBe('MaxPriceInvalid');
    expect(port.asked).toEqual([]);
  });
});

describe('a search and the booking window of the listings', () => {
  // The search is made on 2027-02-27: a stay from 2027-03-01 starts 2 days ahead.
  const madeOn = new Date('2027-02-27T12:00:00Z');
  const withWindow = (id: string, bookingWindow: { minNoticeDays: number; maxAdvanceDays: number }) => ({
    ...terms(id, 9000),
    bookingWindow,
  });

  it('does not find a listing that wants more notice than the stay gives, nor one booked further ahead than it takes', async () => {
    const port = new ListingTermsDouble([
      withWindow('needs-more-notice', { minNoticeDays: 3, maxAdvanceDays: 365 }),
      withWindow('too-far-ahead', { minNoticeDays: 0, maxAdvanceDays: 1 }),
      withWindow('within', { minNoticeDays: 2, maxAdvanceDays: 10 }),
    ]);

    const result = await handlerWith(port).execute(
      { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-03' },
      context,
      madeOn,
    );

    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['within']);
  });

  it('keeps finding a listing for a stay with no check-in date, whatever its window', async () => {
    const port = new ListingTermsDouble([withWindow('any-window', { minNoticeDays: 30, maxAdvanceDays: 31 })]);

    const result = await handlerWith(port).execute({ city: 'Lisbon' }, context, madeOn);

    expect(result.isSuccess() && result.data.map(listing => listing.id)).toEqual(['any-window']);
  });
});
