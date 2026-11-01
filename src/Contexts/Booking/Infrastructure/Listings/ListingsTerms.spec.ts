import {
  IPublishedListingQueries,
  PublishedListing,
} from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';

const listing = (id: string, nightlyPrice: number): PublishedListing => ({
  id,
  hostId: `host-of-${id}`,
  title: `Place ${id}`,
  city: 'Porto',
  capacity: 2,
  nightlyPrice,
  cleaningFee: 500,
  cancellationPolicy: 'strict',
  status: ListingStatus.PUBLISHED,
});

/** Listings' read side as a double: it answers the listings it holds, in the order it holds them. */
class PublishedListingsDouble implements IPublishedListingQueries {
  asked: Array<{ city: string; guests: number }> = [];
  constructor(private readonly held: PublishedListing[]) {}
  async publishedIn(city: string, guests: number): Promise<PublishedListing[]> {
    this.asked.push({ city, guests });
    return this.held;
  }
}

describe('ListingsTerms', () => {
  it('keeps the order the read side gives, and adds and drops no listing', async () => {
    const held = [listing('first', 6000), listing('second', 6000), listing('third', 9500)];
    const terms = new ListingsTerms(new PublishedListingsDouble(held));

    const answer = await terms.publishedIn('Porto', 2);

    expect(answer.map(each => each.id)).toEqual(['first', 'second', 'third']);
  });

  it("asks the read side for the city and the guests as they are, and answers in Booking's words", async () => {
    const read = new PublishedListingsDouble([listing('only', 7000)]);
    const answer = await new ListingsTerms(read).publishedIn('PORTO', 2);

    expect(read.asked).toEqual([{ city: 'PORTO', guests: 2 }]);
    expect(answer).toEqual([
      {
        id: 'only',
        hostId: 'host-of-only',
        title: 'Place only',
        city: 'Porto',
        capacity: 2,
        nightlyPrice: 7000,
        cleaningFee: 500,
        cancellationPolicy: 'strict',
        status: 'published',
      },
    ]);
  });

  it('answers nothing when the read side holds nothing', async () => {
    expect(await new ListingsTerms(new PublishedListingsDouble([])).publishedIn('Porto', 1)).toEqual([]);
  });
});
