import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { SqliteListingQueries } from '@Contexts/Listings/Infrastructure/Sqlite/SqliteListingQueries';
import { listingsSchema } from '@Contexts/Listings/Infrastructure/Sqlite/listingsSchema';

type Row = {
  id: string;
  city?: string;
  capacity?: number;
  nightlyPrice?: number;
  status?: string;
  firstPublishedAt?: string | null;
};

/**
 * The contract of the published listings' read side: the order it answers in, the city matched whatever its
 * case, the guests it takes, and the states that are never found.
 */
describe('SqliteListingQueries.publishedIn', () => {
  let dir: string;
  let db: SqliteDatabase;
  let queries: SqliteListingQueries;

  const insert = ({
    id,
    city = 'Lisbon',
    capacity = 4,
    nightlyPrice = 10000,
    status = 'published',
    firstPublishedAt = '2026-01-01T10:00:00.000Z',
  }: Row) => {
    db.writer
      .prepare(
        `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
           status, created_at, first_published_at, version)
         VALUES (?, 'host', 'A place', ?, ?, ?, 0, 'flexible', ?, '2026-01-01T09:00:00.000Z', ?, 1)`,
      )
      .run(id, city, capacity, nightlyPrice, status, firstPublishedAt);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-search-'));
    db = new SqliteDatabase(() => join(dir, 'listings.sqlite'), [listingsSchema]);
    db.open();
    queries = new SqliteListingQueries(db);
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers the lowest nightly price first, then the first published, then the id', async () => {
    insert({ id: 'c', nightlyPrice: 12000, firstPublishedAt: '2026-01-05T10:00:00.000Z' });
    insert({ id: 'b', nightlyPrice: 9000, firstPublishedAt: '2026-01-09T10:00:00.000Z' });
    insert({ id: 'a', nightlyPrice: 9000, firstPublishedAt: '2026-01-02T10:00:00.000Z' });
    insert({ id: 'd', nightlyPrice: 9000, firstPublishedAt: '2026-01-02T10:00:00.000Z' });

    const found = await queries.publishedIn('Lisbon', 1);

    expect(found.map(listing => listing.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('matches the city whatever its case, and an accented city whatever its case too', async () => {
    insert({ id: 'lower', city: 'lisbon' });
    insert({ id: 'upper', city: 'LISBON' });
    insert({ id: 'zurich', city: 'Zürich' });
    insert({ id: 'zurich-upper', city: 'ZÜRICH' });
    insert({ id: 'elsewhere', city: 'Porto' });

    expect((await queries.publishedIn('Lisbon', 1)).map(listing => listing.id).sort()).toEqual(['lower', 'upper']);
    expect((await queries.publishedIn('zürich', 1)).map(listing => listing.id).sort()).toEqual([
      'zurich',
      'zurich-upper',
    ]);
  });

  it('takes only the listings with capacity for every guest asked for', async () => {
    insert({ id: 'small', capacity: 2 });
    insert({ id: 'exact', capacity: 4 });
    insert({ id: 'big', capacity: 8 });

    expect((await queries.publishedIn('Lisbon', 4)).map(listing => listing.id)).toEqual(['big', 'exact']);
    expect((await queries.publishedIn('Lisbon', 5)).map(listing => listing.id)).toEqual(['big']);
  });

  it('never finds a listing that is a draft, suspended or archived', async () => {
    insert({ id: 'live' });
    insert({ id: 'draft', status: 'draft', firstPublishedAt: null });
    insert({ id: 'suspended', status: 'suspended' });
    insert({ id: 'archived', status: 'archived' });

    expect((await queries.publishedIn('Lisbon', 1)).map(listing => listing.id)).toEqual(['live']);
  });

  it('answers the terms of each listing as it is stored', async () => {
    insert({ id: 'one', nightlyPrice: 9900, capacity: 3 });

    const [found] = await queries.publishedIn('Lisbon', 1);

    expect(found).toEqual({
      id: 'one',
      hostId: 'host',
      title: 'A place',
      city: 'Lisbon',
      capacity: 3,
      nightlyPrice: 9900,
      cleaningFee: 0,
      cancellationPolicy: 'flexible',
      status: 'published',
      minNights: 1,
      maxNights: 365,
      touristTax: 0,
      bookingMode: 'instant',
      amenities: [],
      houseRules: { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' },
    });
  });
});
