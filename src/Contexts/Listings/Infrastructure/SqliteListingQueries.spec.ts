import { Id } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Listing } from '@Contexts/Listings/Domain/Listing/Listing';
import { ListingDescription } from '@Contexts/Listings/Domain/Listing/ListingDescription';
import { SqliteListingQueries } from './SqliteListingQueries';
import { SqliteListings } from './SqliteListings';

/**
 * The contract of Booking's ListingTerms port, held where it is answered: the published listings of a city, in the
 * order the port states (cheapest nightly price, then first published, then id), that take the guests.
 */
let database: SqliteDatabase;
let listings: SqliteListings;
let queries: SqliteListingQueries;
beforeEach(() => {
  database = new SqliteDatabase(':memory:');
  listings = new SqliteListings(database);
  queries = new SqliteListingQueries(database);
});
afterEach(() => database.close());

function description(overrides: { city?: string; capacity?: number; nightlyPrice?: number } = {}) {
  const created = ListingDescription.create({
    title: 'A place',
    city: overrides.city ?? 'Lisbon',
    capacity: overrides.capacity ?? 2,
    nightlyPrice: overrides.nightlyPrice ?? 10000,
    cleaningFee: 0,
    cancellationPolicy: 'flexible',
  });
  if (created.isFailure()) throw new Error('the description is invalid');
  return created.data;
}

/** Saves a listing, published at `at` (or left as a draft), and returns its id. */
async function save(
  host: Id,
  options: { at?: Date; draft?: boolean; city?: string; capacity?: number; nightlyPrice?: number } = {},
): Promise<string> {
  const listing = Listing.create({ hostId: host, description: description(options) });
  if (!options.draft) listing.publish(host, options.at);
  await listings.save(listing);
  return listing.toSnapshot().id;
}

describe('SqliteListingQueries.findPublishedInCity', () => {
  it('orders by the cheapest nightly price, then the first publication, then id', async () => {
    const host = Id.generate();
    const late = new Date('2027-01-05T10:00:00Z');
    const early = new Date('2027-01-01T10:00:00Z');
    const dear = await save(host, { nightlyPrice: 20000, at: early });
    const cheapLate = await save(host, { nightlyPrice: 9000, at: late });
    const cheapEarlyA = await save(host, { nightlyPrice: 9000, at: early });
    const cheapEarlyB = await save(host, { nightlyPrice: 9000, at: early });

    const found = await queries.findPublishedInCity('Lisbon', 1);

    const tie = [cheapEarlyA, cheapEarlyB].sort();
    expect(found.map(each => each.id)).toEqual([...tie, cheapLate, dear]);
  });

  it('finds only the published listings: no draft, suspended or archived one', async () => {
    const host = Id.generate();
    const published = await save(host, { at: new Date('2027-01-01T10:00:00Z') });
    await save(host, { draft: true });
    const suspended = Listing.create({ hostId: host, description: description() });
    suspended.publish(host, new Date('2027-01-02T10:00:00Z'));
    suspended.suspend(host);
    await listings.save(suspended);
    const archived = Listing.create({ hostId: host, description: description() });
    archived.publish(host, new Date('2027-01-03T10:00:00Z'));
    archived.archive(host);
    await listings.save(archived);

    const found = await queries.findPublishedInCity('Lisbon', 1);

    expect(found.map(each => each.id)).toEqual([published]);
  });

  it('matches the city whatever its case, and no other city', async () => {
    const host = Id.generate();
    const lisbon = await save(host, { city: 'Lisbon' });
    await save(host, { city: 'Porto' });

    const found = await queries.findPublishedInCity('LISBON', 1);

    expect(found.map(each => each.id)).toEqual([lisbon]);
  });

  it('keeps only the listings that take that many guests', async () => {
    const host = Id.generate();
    const small = await save(host, { capacity: 2 });
    const large = await save(host, { capacity: 4 });

    expect((await queries.findPublishedInCity('Lisbon', 3)).map(each => each.id)).toEqual([large]);
    expect((await queries.findPublishedInCity('Lisbon', 2)).map(each => each.id).sort()).toEqual([small, large].sort());
  });
});
