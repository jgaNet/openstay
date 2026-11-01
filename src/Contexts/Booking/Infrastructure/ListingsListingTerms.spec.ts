import { IListingQueries, ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { ListingsListingTerms } from '@Contexts/Booking/Infrastructure/ListingsListingTerms';

const view = (id: string, nightlyPrice: number): ListingView => ({
  id,
  hostId: 'host',
  title: 'A place',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice,
  cleaningFee: 500,
  cancellationPolicy: 'strict',
  status: 'published',
});

// The ListingTerms contract (ADR 4): the adapter asks Listings' read model, which keeps the stated order
// (its own spec holds it), and hands it on as it came, translated, never re-sorted.
describe('ListingTerms, answered by Listings', () => {
  it('asks for the city and the guests, and keeps the order Listings gives', async () => {
    const asked: [string, number][] = [];
    const listings = {
      findPublishedIn: async (city: string, guests: number) => {
        asked.push([city, guests]);
        return [view('b', 9000), view('a', 12000)];
      },
    } as unknown as IListingQueries;

    const found = await new ListingsListingTerms(listings).publishedIn('lisbon', 2);
    expect(asked).toEqual([['lisbon', 2]]);
    expect(found).toEqual([view('b', 9000), view('a', 12000)]);
  });
});
