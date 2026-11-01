import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { SqliteListingQueries } from '@Contexts/Listings/Infrastructure/SqliteListingQueries';

// The order and the filter Booking's ListingTerms port states (ADR 4), held where they are kept: Listings' read model.
describe('the published listings of a city', () => {
  let source: SqliteDataSource;
  let queries: SqliteListingQueries;
  let rowid = 0;

  const listing = (
    id: string,
    { city = 'Lisbon', capacity = 4, nightlyPrice = 10000, status = 'published', firstPublishedAt = '2026-01-01' } = {},
  ) =>
    source.database
      .prepare(
        `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee,
           cancellation_policy, status, drafted_at, first_published_at, version)
         VALUES (?, 'host', 'A place', ?, ?, ?, 0, 'flexible', ?, ?, ?, 1)`,
      )
      .run(id, city, capacity, nightlyPrice, status, `2025-12-${String(++rowid).padStart(2, '0')}`, firstPublishedAt);

  beforeEach(() => {
    source = SqliteDataSource.open(':memory:');
    queries = new SqliteListingQueries(source);
    source.database.exec('DELETE FROM listings');
  });

  it('gives the cheapest first, then the first published, then by id', async () => {
    listing('d', { nightlyPrice: 9000, firstPublishedAt: '2026-03-01' });
    listing('c', { nightlyPrice: 10000, firstPublishedAt: '2026-02-01' });
    listing('b', { nightlyPrice: 10000, firstPublishedAt: '2026-01-01' });
    listing('a', { nightlyPrice: 10000, firstPublishedAt: '2026-02-01' });
    listing('e', { nightlyPrice: 8000, firstPublishedAt: '2026-04-01' });

    expect((await queries.findPublishedIn('Lisbon', 1)).map(({ id }) => id)).toEqual(['e', 'd', 'b', 'a', 'c']);
  });

  it('finds the published listings of the city, whatever its case, that take the guests', async () => {
    listing('published', { city: 'Lisbon' });
    listing('other-case', { city: 'LISBON', nightlyPrice: 20000 });
    listing('too-small', { capacity: 2 });
    listing('elsewhere', { city: 'Porto' });
    for (const status of ['draft', 'suspended', 'archived']) listing(status, { status });

    const found = await queries.findPublishedIn('lisbon', 3);
    expect(found.map(({ id }) => id)).toEqual(['published', 'other-case']);
    expect(found[0]).toEqual({
      id: 'published',
      hostId: 'host',
      title: 'A place',
      city: 'Lisbon',
      capacity: 4,
      nightlyPrice: 10000,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
      status: 'published',
      minNights: 1,
      maxNights: 365,
      touristTax: 0,
      bookingMode: 'instant',
    });
    expect(await queries.findPublishedIn('Madrid', 1)).toEqual([]);
  });
});
