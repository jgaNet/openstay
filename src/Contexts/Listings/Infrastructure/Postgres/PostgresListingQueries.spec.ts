import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PublishedListingFilters } from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { PostgresListingQueries } from '@Contexts/Listings/Infrastructure/Postgres/PostgresListingQueries';
import { listingsSchema } from '@Contexts/Listings/Infrastructure/Postgres/listingsSchema';
import { databaseFor } from '@Architecture/Infrastructure/Postgres/testDatabase';

type Row = {
  id: string;
  city?: string;
  capacity?: number;
  nightlyPrice?: number;
  status?: string;
  firstPublishedAt?: string | null;
  amenities?: string[];
  housePets?: boolean;
};

const NONE: PublishedListingFilters = { amenities: [], pets: false };

/**
 * The contract of the published listings' read side: the order it answers in, the city matched whatever its
 * case, the guests it takes, and the states that are never found.
 */
describe('PostgresListingQueries.publishedIn', () => {
  let dir: string;
  let db: PostgresDatabase;
  let queries: PostgresListingQueries;

  const insert = async ({
    id,
    city = 'Lisbon',
    capacity = 4,
    nightlyPrice = 10000,
    status = 'published',
    firstPublishedAt = '2026-01-01T10:00:00.000Z',
    amenities = [],
    housePets = false,
  }: Row) => {
    await db.writer.run(
      `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
           status, created_at, first_published_at, amenities, house_pets, version)
         VALUES (?, 'host', 'A place', ?, ?, ?, 0, 'flexible', ?, '2026-01-01T09:00:00.000Z', ?, ?, ?, 1)`,
      id,
      city,
      capacity,
      nightlyPrice,
      status,
      firstPublishedAt,
      JSON.stringify(amenities),
      housePets ? 1 : 0,
    );
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-search-'));
    const url = await databaseFor(dir);
    db = new PostgresDatabase(() => url, [{ name: 'listings', ddl: listingsSchema }]);
    await db.open();
    queries = new PostgresListingQueries(db);
  });

  afterEach(async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers the lowest nightly price first, then the first published, then the id', async () => {
    await insert({ id: 'c', nightlyPrice: 12000, firstPublishedAt: '2026-01-05T10:00:00.000Z' });
    await insert({ id: 'b', nightlyPrice: 9000, firstPublishedAt: '2026-01-09T10:00:00.000Z' });
    await insert({ id: 'a', nightlyPrice: 9000, firstPublishedAt: '2026-01-02T10:00:00.000Z' });
    await insert({ id: 'd', nightlyPrice: 9000, firstPublishedAt: '2026-01-02T10:00:00.000Z' });

    const found = await queries.publishedIn('Lisbon', 1, NONE);

    expect(found.map(listing => listing.id)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('matches the city whatever its case, and an accented city whatever its case too', async () => {
    await insert({ id: 'lower', city: 'lisbon' });
    await insert({ id: 'upper', city: 'LISBON' });
    await insert({ id: 'zurich', city: 'Zürich' });
    await insert({ id: 'zurich-upper', city: 'ZÜRICH' });
    await insert({ id: 'elsewhere', city: 'Porto' });

    expect((await queries.publishedIn('Lisbon', 1, NONE)).map(listing => listing.id).sort()).toEqual([
      'lower',
      'upper',
    ]);
    expect((await queries.publishedIn('zürich', 1, NONE)).map(listing => listing.id).sort()).toEqual([
      'zurich',
      'zurich-upper',
    ]);
  });

  it('takes only the listings with capacity for every guest asked for', async () => {
    await insert({ id: 'small', capacity: 2 });
    await insert({ id: 'exact', capacity: 4 });
    await insert({ id: 'big', capacity: 8 });

    expect((await queries.publishedIn('Lisbon', 4, NONE)).map(listing => listing.id)).toEqual(['big', 'exact']);
    expect((await queries.publishedIn('Lisbon', 5, NONE)).map(listing => listing.id)).toEqual(['big']);
  });

  it('never finds a listing that is a draft, suspended or archived', async () => {
    await insert({ id: 'live' });
    await insert({ id: 'draft', status: 'draft', firstPublishedAt: null });
    await insert({ id: 'suspended', status: 'suspended' });
    await insert({ id: 'archived', status: 'archived' });

    expect((await queries.publishedIn('Lisbon', 1, NONE)).map(listing => listing.id)).toEqual(['live']);
  });

  it('answers the terms of each listing as it is stored', async () => {
    await insert({ id: 'one', nightlyPrice: 9900, capacity: 3 });

    const [found] = await queries.publishedIn('Lisbon', 1, NONE);

    expect(found).toEqual({
      id: 'one',
      hostId: 'host',
      organisationId: null,
      extraGuests: null,
      lastMinute: null,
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
      location: null,
      discounts: { weeklyPercent: 0, monthlyPercent: 0 },
      bookingWindow: { minNoticeDays: 0, maxAdvanceDays: 365 },
      arrivalDays: {
        checkInDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
        checkOutDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'],
      },
    });
  });

  it('keeps the listings under the highest nightly price, in the same order', async () => {
    await insert({ id: 'dear', nightlyPrice: 15000 });
    await insert({ id: 'at', nightlyPrice: 9000, firstPublishedAt: '2026-01-03T10:00:00.000Z' });
    await insert({ id: 'cheap', nightlyPrice: 8000 });

    const found = await queries.publishedIn('Lisbon', 1, { maxNightlyPrice: 9000, amenities: [], pets: false });

    expect(found.map(listing => listing.id)).toEqual(['cheap', 'at']);
  });

  it('keeps the listings that have every amenity asked for, and no others', async () => {
    await insert({ id: 'both', amenities: ['pool', 'wifi'] });
    await insert({ id: 'one', amenities: ['wifi'] });
    await insert({ id: 'none' });

    const both = await queries.publishedIn('Lisbon', 1, { amenities: ['pool', 'wifi'], pets: false });
    const wifi = await queries.publishedIn('Lisbon', 1, { amenities: ['wifi'], pets: false });

    expect(both.map(listing => listing.id)).toEqual(['both']);
    expect(wifi.map(listing => listing.id).sort()).toEqual(['both', 'one']);
  });

  it('keeps the listings that allow pets when asked, and every one otherwise', async () => {
    await insert({ id: 'pets', housePets: true });
    await insert({ id: 'no' });

    const withPets = await queries.publishedIn('Lisbon', 1, { amenities: [], pets: true });
    const any = await queries.publishedIn('Lisbon', 1, NONE);

    expect(withPets.map(listing => listing.id)).toEqual(['pets']);
    expect(any.map(listing => listing.id).sort()).toEqual(['no', 'pets']);
  });
});

describe('PostgresListingQueries.publishedIn, by area', () => {
  let dir: string;
  let db: PostgresDatabase;
  let queries: PostgresListingQueries;

  const insertAt = async (id: string, latitude: number | null, longitude: number | null, city = 'Lisbon') => {
    await db.writer.run(
      `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy,
           status, created_at, first_published_at, latitude, longitude, version)
         VALUES (?, 'host', 'A place', ?, 4, 10000, 0, 'flexible', 'published', '2026-01-01T09:00:00.000Z',
           '2026-01-01T10:00:00.000Z', ?, ?, 1)`,
      id,
      city,
      latitude,
      longitude,
    );
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'openstay-area-'));
    const url = await databaseFor(dir);
    db = new PostgresDatabase(() => url, [{ name: 'listings', ddl: listingsSchema }]);
    await db.open();
    queries = new PostgresListingQueries(db);
  });

  afterEach(async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers the listings inside the box, its edges included, and never one with no place', async () => {
    await insertAt('inside', 38.75, -9.15);
    await insertAt('on-south-west', 38.7, -9.2);
    await insertAt('on-north-east', 38.8, -9.1);
    await insertAt('outside', 38.9, -9.15);
    await insertAt('unplaced', null, null);
    const area = { south: 38.7, west: -9.2, north: 38.8, east: -9.1 };

    const found = await queries.publishedIn(undefined, 1, { amenities: [], pets: false, area });

    expect(found.map(listing => listing.id).sort()).toEqual(['inside', 'on-north-east', 'on-south-west']);
  });

  it('narrows by the city as well, when a city is named with the area', async () => {
    await insertAt('in-lisbon', 38.75, -9.15, 'Lisbon');
    await insertAt('in-porto', 38.75, -9.15, 'Porto');
    const area = { south: 38.7, west: -9.2, north: 38.8, east: -9.1 };

    const found = await queries.publishedIn('porto', 1, { amenities: [], pets: false, area });

    expect(found.map(listing => listing.id)).toEqual(['in-porto']);
  });

  it('shows each listing its place, or none until it has one', async () => {
    await insertAt('placed', 38.75, -9.15);
    await insertAt('unplaced', null, null);

    const found = await queries.publishedIn(undefined, 1, { amenities: [], pets: false });

    const byId = Object.fromEntries(found.map(listing => [listing.id, listing]));
    expect(byId.placed).toMatchObject({ location: { latitude: 38.75, longitude: -9.15 } });
    expect(byId.unplaced).toMatchObject({ location: null });
  });
});
