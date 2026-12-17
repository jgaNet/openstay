import { Id } from '@Architecture/Domain';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { PostgresListingQueries } from './PostgresListingQueries';
import { PostgresListings } from './PostgresListings';

const NOW = new Date('2026-12-17T10:00:00.000Z');

/**
 * A listing's own history (ADR 167): each change the listing made is stored with it, at the one clock's time; a listing made before
 * the history is given its drafting and its first publication, once, from what it already stores.
 */
describe('PostgresListings history', () => {
  it('gives a listing made before the history its drafting and its first publication, once', async () => {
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
        version INTEGER NOT NULL
      );
      INSERT INTO listings.listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, first_published_at, version)
      VALUES
        ('published', 'host-1', 'An old place', 'Lisbon', 2, 10000, 0, 'flexible', 'published', '2026-01-01T00:00:00.000Z', 1),
        ('draft', 'host-2', 'A draft', 'Porto', 2, 10000, 0, 'flexible', 'draft', NULL, 1);
    `);

    const listings = new PostgresListings(database, () => NOW);
    await database.migrate();
    await database.migrate();
    const queries = new PostgresListingQueries(database);

    expect(await queries.findChanges('published')).toEqual([
      { fact: 'ListingDrafted', by: 'host-1', details: {}, at: '2026-01-01T00:00:00.000Z' },
      { fact: 'ListingPublished', by: 'host-1', details: {}, at: '2026-01-01T00:00:00.000Z' },
    ]);
    expect(await queries.findChanges('draft')).toEqual([
      { fact: 'ListingDrafted', by: 'host-2', details: {}, at: null },
    ]);

    // A change made since is stored with the listing, by its author, at the clock's time.
    const listing = (await listings.findById('published'))!;
    listing.suspend({ id: new Id('host-1'), managesOrganisation: false });
    expect((await listings.save(listing)).isSuccess()).toBe(true);
    expect((await queries.findChanges('published')).at(-1)).toEqual({
      fact: 'ListingSuspended',
      by: 'host-1',
      details: {},
      at: NOW.toISOString(),
    });
  });
});
