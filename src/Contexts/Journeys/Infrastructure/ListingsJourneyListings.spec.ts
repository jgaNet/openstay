import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { ListingsJourneyListings } from './ListingsJourneyListings';

const listing = (id: string, status: ListingStatus, bookingMode = 'instant') =>
  ({ id, status, bookingMode, title: `Listing ${id}`, city: 'Biarritz', capacity: 4 }) as ListingView;

function over(listings: ListingView[]): ListingsJourneyListings {
  const queries = {
    findView: async (id: string) => listings.find(it => it.id === id) ?? null,
  } as unknown as IListingQueries;
  return new ListingsJourneyListings(queries);
}

describe('ListingsJourneyListings (Journeys asks Listings, ADR 195)', () => {
  const adapter = over([
    listing('published', ListingStatus.PUBLISHED),
    listing('on-request', ListingStatus.PUBLISHED, 'request'),
    listing('draft', ListingStatus.DRAFT),
    listing('suspended', ListingStatus.SUSPENDED),
  ]);

  it('answers a published listing in the journey’s words: title, city, capacity, whether it books at once', async () => {
    expect(await adapter.findListing('published')).toEqual({
      id: 'published',
      title: 'Listing published',
      city: 'Biarritz',
      capacity: 4,
      instantBooking: true,
    });
    expect((await adapter.findListing('on-request'))?.instantBooking).toBe(false);
  });

  it('answers none for a listing that is not published, and for none', async () => {
    expect(await adapter.findListing('draft')).toBeNull();
    expect(await adapter.findListing('suspended')).toBeNull();
    expect(await adapter.findListing('missing')).toBeNull();
  });
});
