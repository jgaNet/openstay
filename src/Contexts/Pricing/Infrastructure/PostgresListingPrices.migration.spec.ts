import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresListingPriceQueries } from './PostgresListingPriceQueries';
import { PostgresListingPrices } from './PostgresListingPrices';

/**
 * A database made before the move (ADR 45) keeps a listing's discounts and seasons in Listings' tables. Opening it copies them
 * into Pricing's tables, once, for each listing that has no prices in Pricing yet; a later open copies nothing again, so what
 * Pricing changed stays changed.
 */
describe('PostgresListingPrices migration', () => {
  it('copies the discounts and the seasons of a listing made before the move, and never copies them again', async () => {
    const database = await openEphemeralDatabase();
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
        weekly_discount_percent INTEGER NOT NULL DEFAULT 0,
        monthly_discount_percent INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL
      );
      CREATE TABLE listings.listing_seasonal_prices (
        listing_id TEXT NOT NULL REFERENCES listings.listings (id),
        night TEXT NOT NULL,
        nightly_price INTEGER NOT NULL,
        PRIMARY KEY (listing_id, night)
      );
      INSERT INTO listings.listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, weekly_discount_percent, monthly_discount_percent, version)
      VALUES ('old-listing', 'host-1', 'An old place', 'Lisbon', 2, 10000, 0, 'flexible', 'published', '2027-01-01T00:00:00.000Z', 10, 20, 1);
      INSERT INTO listings.listing_seasonal_prices (listing_id, night, nightly_price)
      VALUES ('old-listing', '2027-08-01', 20000), ('old-listing', '2027-08-02', 20000);
    `);

    // Listings' tables, as they were before the move: the schema is declared so that the copy finds them on the search path.
    database.declare('listings', '');
    new PostgresListingPrices(database);
    await database.migrate();

    const queries = new PostgresListingPriceQueries(database);
    expect((await queries.findTerms(['old-listing'])).get('old-listing')?.discounts).toEqual({
      weeklyPercent: 10,
      monthlyPercent: 20,
    });
    expect(await queries.findNightlyPrices('old-listing', '2027-08-01', '2027-08-03', 10000)).toEqual([
      { date: '2027-08-01', nightlyPrice: 20000 },
      { date: '2027-08-02', nightlyPrice: 20000 },
    ]);

    // Pricing changes the prices; the next open copies nothing again, so the change stays.
    await database.run('UPDATE listing_prices SET weekly_discount_percent = 0 WHERE listing_id = ?', 'old-listing');
    await database.run('DELETE FROM listing_priced_nights WHERE listing_id = ?', 'old-listing');
    // Listings' tables, as they were before the move: the schema is declared so that the copy finds them on the search path.
    database.declare('listings', '');
    new PostgresListingPrices(database);
    await database.migrate();

    expect((await queries.findTerms(['old-listing'])).get('old-listing')?.discounts.weeklyPercent).toBe(0);
    expect(await queries.findNightlyPrices('old-listing', '2027-08-01', '2027-08-03', 10000)).toEqual([
      { date: '2027-08-01', nightlyPrice: 10000 },
      { date: '2027-08-02', nightlyPrice: 10000 },
    ]);
    await database.close();
  });
});
