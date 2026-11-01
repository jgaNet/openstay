import {
  IPublishedListingQueries,
  PublishedListing,
  PublishedListingFilters,
} from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { IListingTermsQueries, ListingTermsRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { NightlyPrice } from '@Contexts/Listings/Domain/Listing/Season';
import { Viewer } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

import { ListingsTerms } from '@Contexts/Booking/Infrastructure/Listings/ListingsTerms';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';

const listing = (id: string, nightlyPrice: number): PublishedListing => ({
  id,
  hostId: `host-of-${id}`,
  organisationId: null,
  title: `Place ${id}`,
  city: 'Porto',
  capacity: 2,
  nightlyPrice,
  cleaningFee: 500,
  cancellationPolicy: 'strict',
  houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
  status: ListingStatus.PUBLISHED,
  minNights: 2,
  maxNights: 30,
  touristTax: 150,
  bookingMode: 'request',
  discounts: { weeklyPercent: 10, monthlyPercent: 20 },
  bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 90 },
  arrivalDays: { checkInDays: ['saturday'], checkOutDays: ['saturday'] },
});

/** Listings' read side as a double: it answers the listings it holds, in the order it holds them. */
class PublishedListingsDouble implements IPublishedListingQueries {
  asked: Array<{ city: string; guests: number; filters: PublishedListingFilters }> = [];
  constructor(private readonly held: PublishedListing[]) {}
  async publishedIn(city: string, guests: number, filters: PublishedListingFilters): Promise<PublishedListing[]> {
    this.asked.push({ city, guests, filters });
    return this.held;
  }
}

/** Listings' terms by id as a double: it answers the listing it holds, when the caller is asked to see it. */
class TermsDouble implements IListingTermsQueries {
  asked: Array<{ id: string; callerId: string | undefined }> = [];
  askedNights: Array<{ id: string; callerId: string | undefined; from: string; to: string }> = [];
  constructor(
    private readonly held: ListingTermsRecord | undefined,
    private readonly nights: NightlyPrice[] | undefined = undefined,
  ) {}
  async visibleTerms(id: string, viewer: Viewer): Promise<ListingTermsRecord | undefined> {
    this.asked.push({ id, callerId: viewer.id });
    return this.held;
  }
  async hostedBy(): Promise<ListingTermsRecord[]> {
    return this.held ? [this.held] : [];
  }
  async visibleNightlyPrices(
    id: string,
    viewer: Viewer,
    span: { from: string; to: string },
  ): Promise<NightlyPrice[] | undefined> {
    this.askedNights.push({ id, callerId: viewer.id, from: span.from, to: span.to });
    return this.nights;
  }
}

const noTerms = new TermsDouble(undefined);

/** Booking's Collaborators as a double: no account is a member of any organisation. */
const nobody: ICollaborators = {
  accessIn: async () => undefined,
  organisationsOf: async () => [],
};

const NO_FILTERS: PublishedListingFilters = { amenities: [], pets: false };

describe('ListingsTerms', () => {
  it('keeps the order the read side gives, and adds and drops no listing', async () => {
    const held = [listing('first', 6000), listing('second', 6000), listing('third', 9500)];
    const terms = new ListingsTerms(new PublishedListingsDouble(held), noTerms, nobody);

    const answer = await terms.publishedIn('Porto', 2, NO_FILTERS);

    expect(answer.map(each => each.id)).toEqual(['first', 'second', 'third']);
  });

  it("asks the read side for the city and the guests as they are, and answers in Booking's words", async () => {
    const read = new PublishedListingsDouble([listing('only', 7000)]);
    const answer = await new ListingsTerms(read, noTerms, nobody).publishedIn('PORTO', 2, NO_FILTERS);

    expect(read.asked).toEqual([{ city: 'PORTO', guests: 2, filters: NO_FILTERS }]);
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
        minNights: 2,
        maxNights: 30,
        touristTax: 150,
        bookingMode: 'request',
        houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
        discounts: { weeklyPercent: 10, monthlyPercent: 20 },
        bookingWindow: { minNoticeDays: 2, maxAdvanceDays: 90 },
        arrivalDays: { checkInDays: ['saturday'], checkOutDays: ['saturday'] },
      },
    ]);
  });

  it('hands the filters to the read side as they are, and keeps what it answers', async () => {
    const read = new PublishedListingsDouble([listing('kept', 4000)]);
    const filters = { maxNightlyPrice: 5000, amenities: ['pool' as const], pets: true };

    const answer = await new ListingsTerms(read, noTerms, nobody).publishedIn('Porto', 2, filters);

    expect(read.asked).toEqual([{ city: 'Porto', guests: 2, filters }]);
    expect(answer.map(each => each.id)).toEqual(['kept']);
  });

  it('answers nothing when the read side holds nothing', async () => {
    expect(
      await new ListingsTerms(new PublishedListingsDouble([]), noTerms, nobody).publishedIn('Porto', 1, NO_FILTERS),
    ).toEqual([]);
  });

  it('answers a listing by id as the caller may see it, and nothing when Listings hides it', async () => {
    const seen = new TermsDouble({ ...listing('draft', 8000), status: ListingStatus.DRAFT });
    const answer = await new ListingsTerms(new PublishedListingsDouble([]), seen, nobody).visibleTo(
      'draft',
      'host-of-draft',
    );

    expect(seen.asked).toEqual([{ id: 'draft', callerId: 'host-of-draft' }]);
    expect(answer?.hostId).toBe('host-of-draft');
    expect(answer?.status).toBe('draft');
    expect(
      await new ListingsTerms(new PublishedListingsDouble([]), noTerms, nobody).visibleTo('gone', undefined),
    ).toBeUndefined();
  });
});

describe('ListingsTerms nightly prices', () => {
  it('answers the price of each night of the range as the read side gives it, and asks for the range as it was given', async () => {
    const nights = [
      { date: '2030-06-01', nightlyPrice: 9000 },
      { date: '2030-06-02', nightlyPrice: 7000 },
    ];
    const terms = new TermsDouble(undefined, nights);
    const answer = await new ListingsTerms(new PublishedListingsDouble([]), terms, nobody).visibleNightlyPrices(
      'listing-1',
      'traveller-1',
      '2030-06-01',
      '2030-06-03',
    );
    expect(answer).toEqual([
      { night: '2030-06-01', nightlyPrice: 9000 },
      { night: '2030-06-02', nightlyPrice: 7000 },
    ]);
    expect(terms.askedNights).toEqual([
      { id: 'listing-1', callerId: 'traveller-1', from: '2030-06-01', to: '2030-06-03' },
    ]);
  });

  it('answers undefined when the listing is not seen', async () => {
    const answer = await new ListingsTerms(new PublishedListingsDouble([]), noTerms, nobody).visibleNightlyPrices(
      'gone',
      undefined,
      '2030-06-01',
      '2030-06-02',
    );
    expect(answer).toBeUndefined();
  });
});
