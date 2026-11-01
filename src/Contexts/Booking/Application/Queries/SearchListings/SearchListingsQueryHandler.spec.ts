import { ExecutionContext } from '@Architecture/Application';

import { SearchListingsQueryHandler } from '@Contexts/Booking/Application/Queries';
import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { IListingTerms, ListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';

const listing = (id: string, minNights = 1, maxNights = 365) => ({ id, minNights, maxNights }) as ListingTerms;
const context = {} as ExecutionContext;

describe('SearchListingsQueryHandler', () => {
  const terms: IListingTerms = {
    publishedIn: async () => [listing('c'), listing('a'), listing('b')],
    of: async () => null,
  };
  const asked: string[][] = [];
  const calendars: ICalendars = {
    canGiveEvery: async (ids, nights) => {
      asked.push(nights);
      return ids.filter(id => id !== 'a');
    },
    takenAmong: async () => [],
  };
  const search = new SearchListingsQueryHandler(terms, calendars);

  it('answers in the order the port gives, without a stay asking no calendar', async () => {
    const found = await search.handle({ city: 'Lisbon' }, context);
    expect(found.isSuccess() && found.data.map(({ id }) => id)).toEqual(['c', 'a', 'b']);
    expect(asked).toEqual([]);
  });

  it('leaves out the listings that cannot give every night of the stay, keeping the order', async () => {
    const found = await search.handle({ city: 'Lisbon', checkIn: '2026-05-01', checkOut: '2026-05-03' }, context);
    expect(found.isSuccess() && found.data.map(({ id }) => id)).toEqual(['c', 'b']);
    expect(asked).toEqual([['2026-05-01', '2026-05-02']]);
  });

  it('refuses a search that makes no sense', async () => {
    const refused = await search.handle({ city: 'Lisbon', guests: 0 }, context);
    expect(refused.isFailure() && refused.error.type).toBe('InvalidGuests');
  });

  it('leaves out the listings that take no stay that long', async () => {
    const limited: IListingTerms = {
      publishedIn: async () => [listing('short', 1, 2), listing('fits', 3, 3), listing('long', 4, 30)],
      of: async () => null,
    };
    const found = await new SearchListingsQueryHandler(limited, {
      ...calendars,
      canGiveEvery: async ids => ids,
    }).handle({ city: 'Lisbon', checkIn: '2026-05-01', checkOut: '2026-05-04' }, context);
    expect(found.isSuccess() && found.data.map(({ id }) => id)).toEqual(['fits']);
  });
});
