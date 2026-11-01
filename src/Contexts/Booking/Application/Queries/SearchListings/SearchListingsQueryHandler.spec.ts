import { jest } from '@jest/globals';

import { EventBus, ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { Result } from '@Architecture/Domain';

import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';
import { UnknownAmenity } from '@Contexts/Booking/Domain/Search/SearchExceptions';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;
const context = new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId: '', role: Role.GUEST } });

// The stays below start in July 2026: the clock is set to June 2026, so each one is ahead of today (ADR 21).
beforeAll(() => jest.useFakeTimers({ now: new Date('2026-06-20T10:00:00.000Z') }));
afterAll(() => jest.useRealTimers());

const EVERY_DAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const listing = (id: string): FoundListing => ({
  id,
  hostId: 'host',
  title: id,
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 10000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
  status: 'published',
  minNights: 1,
  maxNights: 365,
  bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
  arrivalDays: { checkInDays: EVERY_DAY, checkOutDays: EVERY_DAY },
});

/** A terms port that answers in the order it is given: the handler must keep it, not sort it. */
function terms(listings: FoundListing[], answer?: Awaited<ReturnType<IListingTerms['findPublished']>>) {
  const findPublished = jest.fn<IListingTerms['findPublished']>(async () => answer ?? Result.ok(listings));
  return { findPublished } as IListingTerms & { findPublished: jest.Mock<IListingTerms['findPublished']> };
}

function calendars(blocked: string[] = []) {
  const canGiveNights = jest.fn<ICalendars['canGiveNights']>(async (id: string) => !blocked.includes(id));
  return { canGiveNights } as ICalendars & { canGiveNights: jest.Mock<ICalendars['canGiveNights']> };
}

describe('SearchListings', () => {
  it('asks the port for the city, in its case, and the guests, which default to 1', async () => {
    const port = terms([]);
    const handler = new SearchListingsQueryHandler(port, calendars());

    await handler.execute({ city: '  lisBON ' }, context);
    expect(port.findPublished).toHaveBeenLastCalledWith({ city: 'lisBON', guests: 1, amenities: [], pets: false });
  });

  it('keeps the order the port answers, and drops the listings whose calendar cannot give the nights', async () => {
    const port = terms([listing('cheap'), listing('blocked'), listing('dear')]);
    const handler = new SearchListingsQueryHandler(port, calendars(['blocked']));

    const result = await handler.execute(
      { city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-03', guests: 2 },
      context,
    );
    expect(result.data?.map(found => found.id)).toEqual(['cheap', 'dear']);
    expect(port.findPublished).toHaveBeenCalledWith({ city: 'Lisbon', guests: 2, amenities: [], pets: false });
  });

  it('does not find a listing whose booking window does not take the check-in, and finds it when it does', async () => {
    const tight = { ...listing('tight'), bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 10 } };
    const wide = { ...listing('wide'), bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 30 } };
    const handler = new SearchListingsQueryHandler(terms([tight, wide]), calendars());

    // Today is 20 June 2026 (the clock of this spec): a check-in on 1 July is 11 days ahead.
    const result = await handler.execute(
      { city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-03', guests: 2 },
      context,
    );
    expect(result.data?.map(found => found.id)).toEqual(['wide']);
  });

  it('does not find a listing whose arrival days do not take the check-in or the check-out, and finds it when they do', async () => {
    const weekends = { ...listing('weekends'), arrivalDays: { checkInDays: ['saturday'], checkOutDays: ['sunday'] } };
    const oneEnd = { ...listing('one-end'), arrivalDays: { checkInDays: ['wednesday'], checkOutDays: ['saturday'] } };
    const midweek = { ...listing('midweek'), arrivalDays: { checkInDays: ['wednesday'], checkOutDays: ['friday'] } };
    const handler = new SearchListingsQueryHandler(terms([weekends, oneEnd, midweek]), calendars());

    // 1 July 2026 is a Wednesday and 3 July a Friday, in UTC (ADR 22).
    const result = await handler.execute(
      { city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-03', guests: 2 },
      context,
    );
    expect(result.data?.map(found => found.id)).toEqual(['midweek']);
  });

  it('asks the port for the filters a search names, and keeps the order it answers', async () => {
    const port = terms([listing('cheap'), listing('dear')]);
    const handler = new SearchListingsQueryHandler(port, calendars());

    const result = await handler.execute(
      { city: 'Lisbon', maxPrice: 15000, amenities: ['wifi', 'pool', 'wifi'], pets: 'true' },
      context,
    );
    expect(port.findPublished).toHaveBeenCalledWith({
      city: 'Lisbon',
      guests: 1,
      maxPrice: 15000,
      amenities: ['wifi', 'pool'],
      pets: true,
    });
    expect(result.data?.map(found => found.id)).toEqual(['cheap', 'dear']);
  });

  it('answers the refusal of the port, which names an amenity it does not know', async () => {
    const port = terms([], Result.fail(new UnknownAmenity()));
    const handler = new SearchListingsQueryHandler(port, calendars());

    const result = await handler.execute({ city: 'Lisbon', amenities: ['jacuzzi'] }, context);
    expect(result.isFailure()).toBe(true);
  });

  it.each([
    ['a highest price below 0', { city: 'Lisbon', maxPrice: -1 }],
    ['a highest price that is not a whole number of cents', { city: 'Lisbon', maxPrice: 12.5 }],
    ['pets that is not true or false', { city: 'Lisbon', pets: 'yes' }],
  ])('refuses %s without asking the port', async (_, fields) => {
    const port = terms([listing('a')]);
    const handler = new SearchListingsQueryHandler(port, calendars());

    const result = await handler.execute(fields, context);
    expect(result.isFailure()).toBe(true);
    expect(port.findPublished).not.toHaveBeenCalled();
  });

  it('does not ask the calendars when no dates are given', async () => {
    const cal = calendars();
    const handler = new SearchListingsQueryHandler(terms([listing('a')]), cal);

    await handler.execute({ city: 'Lisbon' }, context);
    expect(cal.canGiveNights).not.toHaveBeenCalled();
  });

  it('asks the calendars for the nights from check-in up to the night before check-out', async () => {
    const cal = calendars();
    const handler = new SearchListingsQueryHandler(terms([listing('a')]), cal);

    await handler.execute({ city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-04' }, context);
    expect(cal.canGiveNights).toHaveBeenCalledWith('a', '2026-07-01', '2026-07-04', expect.any(String));
  });

  it('drops the listings whose stay limits the stay is shorter or longer than, and asks nothing of them', async () => {
    const short = { ...listing('short'), minNights: 1, maxNights: 2 };
    const long = { ...listing('long'), minNights: 4, maxNights: 365 };
    const fits = { ...listing('fits'), minNights: 2, maxNights: 3 };
    const cal = calendars();
    const handler = new SearchListingsQueryHandler(terms([short, long, fits]), cal);

    const result = await handler.execute({ city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-04' }, context);
    expect(result.data?.map(found => found.id)).toEqual(['fits']);
    expect(cal.canGiveNights).toHaveBeenCalledTimes(1);
  });

  it('keeps the stay limits out of a search without dates, which has no stay to measure', async () => {
    const tight = { ...listing('tight'), minNights: 5, maxNights: 5 };
    const handler = new SearchListingsQueryHandler(terms([tight]), calendars());

    const result = await handler.execute({ city: 'Lisbon' }, context);
    expect(result.data?.map(found => found.id)).toEqual(['tight']);
  });

  it.each([
    ['no city', { city: '  ' }],
    ['a check-in without a check-out', { city: 'Lisbon', checkIn: '2026-07-01' }],
    ['a check-out without a check-in', { city: 'Lisbon', checkOut: '2026-07-03' }],
    ['a check-out on the check-in', { city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-01' }],
    ['a check-out before the check-in', { city: 'Lisbon', checkIn: '2026-07-03', checkOut: '2026-07-01' }],
    ['a day that does not exist', { city: 'Lisbon', checkIn: '2026-02-30', checkOut: '2026-03-02' }],
    ['guests below 1', { city: 'Lisbon', guests: 0 }],
  ])('refuses %s without asking the port', async (_, fields) => {
    const port = terms([listing('a')]);
    const handler = new SearchListingsQueryHandler(port, calendars());

    const result = await handler.execute(fields, context);
    expect(result.isFailure()).toBe(true);
    expect(port.findPublished).not.toHaveBeenCalled();
  });
});
