import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { oneAfterTheOther } from '@Architecture/Infrastructure/Postgres/races.testing';

import { PostgresListingQueries } from './PostgresListingQueries';
import { PostgresListings } from './PostgresListings';

/**
 * A listing is decided about by one transaction at a time, whichever context reads it (ADR 217): a change of its currency, the quote or
 * the booking another context makes from its view, a move to an organisation (ADR 214, I11, I12).
 */
describe('The lock of a listing (ADR 217)', () => {
  let database: PostgresDatabase;
  let listings: PostgresListings;
  let views: PostgresListingQueries;

  beforeEach(async () => {
    database = await openEphemeralDatabase({ writeLocks: 'resources' });
    listings = new PostgresListings(database, () => new Date('2027-01-04T08:00:00Z'));
    views = new PostgresListingQueries(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('I11: a quote or a booking that reads the listing’s view waits for a change of its currency, and the reverse', async () => {
    expect(
      (
        await oneAfterTheOther(
          database,
          () => listings.findById('listing_1'),
          () => views.findView('listing_1'),
        )
      ).waited,
    ).toBe(true);
    expect(
      (
        await oneAfterTheOther(
          database,
          () => views.findView('listing_1'),
          () => listings.findById('listing_1'),
        )
      ).waited,
    ).toBe(true);
  });

  it('leaves two listings to two transactions side by side', async () => {
    expect(
      (
        await oneAfterTheOther(
          database,
          () => listings.findById('listing_1'),
          () => views.findView('listing_2'),
        )
      ).waited,
    ).toBe(false);
  });
});
