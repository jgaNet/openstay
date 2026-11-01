import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { SqliteListingQueries } from './SqliteListingQueries';
import { SqliteListings } from './SqliteListings';

/**
 * A database made before the stay limits and the tourist tax has listings without those columns. Opening it migrates
 * it once: the listing keeps its terms, takes the unset limits (1 and 365) and no tax (0), and the migration is not
 * repeated on the next open.
 */
describe('SqliteListings migration', () => {
  it('gives a listing made before the stay limits and the tourist tax the unset values', async () => {
    const database = new SqliteDatabase(':memory:');
    database.connection.exec(`
      CREATE TABLE listings (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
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
      INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, version)
      VALUES ('old-listing', 'host-1', 'An old place', 'Lisbon', 2, 10000, 0, 'flexible', 'published', '2027-01-01T00:00:00.000Z', 1);
    `);

    new SqliteListings(database);
    const view = await new SqliteListingQueries(database).findView('old-listing');
    expect(view).toMatchObject({ id: 'old-listing', minNights: 1, maxNights: 365, touristTax: 0 });

    new SqliteListings(database);
    expect((await new SqliteListingQueries(database).findView('old-listing'))?.touristTax).toBe(0);
    database.close();
  });
});
