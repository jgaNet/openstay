import { jest } from '@jest/globals';

import { EventBus, ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries/SearchListings/SearchListingsQueryHandler';

const eventBus = { connect: jest.fn(), publish: jest.fn(), subscribe: jest.fn() } as unknown as EventBus;
const context = new ExecutionContext({ traceId: 'trace', eventBus, auth: { subjectId: '', role: Role.GUEST } });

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
});

/** A terms port that answers in the order it is given: the handler must keep it, not sort it. */
function terms(listings: FoundListing[]) {
  const findPublished = jest.fn<IListingTerms['findPublished']>(async () => listings);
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
    expect(port.findPublished).toHaveBeenLastCalledWith({ city: 'lisBON', guests: 1 });
  });

  it('keeps the order the port answers, and drops the listings whose calendar cannot give the nights', async () => {
    const port = terms([listing('cheap'), listing('blocked'), listing('dear')]);
    const handler = new SearchListingsQueryHandler(port, calendars(['blocked']));

    const result = await handler.execute(
      { city: 'Lisbon', checkIn: '2026-07-01', checkOut: '2026-07-03', guests: 2 },
      context,
    );
    expect(result.data?.map(found => found.id)).toEqual(['cheap', 'dear']);
    expect(port.findPublished).toHaveBeenCalledWith({ city: 'Lisbon', guests: 2 });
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
    expect(cal.canGiveNights).toHaveBeenCalledWith('a', '2026-07-01', '2026-07-04');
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
