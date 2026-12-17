import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresListingQueries } from './PostgresListingQueries';
import { PostgresListings } from './PostgresListings';

/**
 * A database made before the stay limits and the tourist tax has listings without those columns. Opening it migrates
 * it once: the listing keeps its terms, takes the unset limits (1 and 365) and no tax (0), and the migration is not
 * repeated on the next open.
 */
describe('PostgresListings migration', () => {
  it('gives a listing made before the stay limits and the tourist tax the unset values', async () => {
    const database = await openEphemeralDatabase();
    // Each context's tables live in the schema the context declares: the old table is the listings schema's one.
    await database.exec(`
      CREATE SCHEMA IF NOT EXISTS listings;
      CREATE TABLE listings.listings (
        seq SERIAL PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        host_id TEXT NOT NULL,
        title TEXT NOT NULL,
        city TEXT NOT NULL,
        capacity INTEGER NOT NULL,
        nightly_price INTEGER NOT NULL,
        cleaning_fee INTEGER NOT NULL,
        cancellation_policy TEXT NOT NULL,
        status TEXT NOT NULL,
        first_published_at TEXT,
        version INTEGER NOT NULL
      );
      INSERT INTO listings.listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, version)
      VALUES ('old-listing', 'host-1', 'An old place', 'Lisbon', 2, 10000, 0, 'flexible', 'published', '2027-01-01T00:00:00.000Z', 1);
    `);

    new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z'));
    await database.migrate();
    const view = await new PostgresListingQueries(database).findView('old-listing');
    expect(view).toMatchObject({ id: 'old-listing', minNights: 1, maxNights: 365, touristTax: 0 });

    // The second open of the same database: the migration changes nothing it already changed.
    await database.migrate();
    expect((await new PostgresListingQueries(database).findView('old-listing'))?.touristTax).toBe(0);
    // A listing made before the units of a room type (ADR 109) is searched on its own, as it always was.
    expect(
      (await new PostgresListings(database, () => new Date('2026-12-17T10:00:00.000Z')).findById('old-listing'))
        ?.unlisted,
    ).toBe(false);
    const searched = await new PostgresListingQueries(database).findPublished({ city: 'Lisbon', area: null }, 1, {
      currency: null,
      maxNightlyPrice: null,
      amenities: [],
      settings: [],
      petsAllowed: false,
    });
    expect(searched.map(each => each.id)).toEqual(['old-listing']);
    await database.close();
  });
});
