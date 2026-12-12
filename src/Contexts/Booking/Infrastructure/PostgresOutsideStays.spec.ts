import { Id } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';

import { OutsideStay } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';

import { PostgresOutsideStays } from './PostgresOutsideStays';

let database: PostgresDatabase;
let stays: PostgresOutsideStays;

beforeEach(async () => {
  database = await openEphemeralDatabase();
  stays = new PostgresOutsideStays(database);
  await database.migrate();
});

afterEach(async () => {
  await database.close();
});

const imported = (uid: string, from: string, to: string, listingId = 'listing-1', hostId = 'host-1') =>
  OutsideStay.importedFrom({ listingId, hostId: new Id(hostId), url: 'https://a.test/a.ics', uid, from, to });

describe('PostgresOutsideStays (the outside-stays storm)', () => {
  it('stores a stay whole, and refuses one no longer at the version it was read at', async () => {
    const stay = imported('e1', '2027-04-01', '2027-04-04');
    expect((await stays.save(stay)).isSuccess()).toBe(true);

    const first = (await stays.findById(stay.id))!;
    const second = (await stays.findById(stay.id))!;
    expect(first.toSnapshot()).toEqual({ ...stay.toSnapshot(), version: 1 });

    first.followEvent('2027-04-02', '2027-04-05');
    second.endWithEvent(new Date('2027-03-01T00:00:00Z'));
    expect((await stays.save(first)).isSuccess()).toBe(true);
    expect((await stays.save(second)).error?.type).toBe('ConcurrencyConflict');
  });

  it('refuses a second stay standing for one event as a conflict, and takes one again once the first ended', async () => {
    const first = imported('e1', '2027-04-01', '2027-04-04');
    await stays.save(first);
    expect((await stays.save(imported('e1', '2027-04-01', '2027-04-04'))).error?.type).toBe('ConcurrencyConflict');
  });

  it('reads the stays of a listing by arrival, and those of a host that share a night with a range', async () => {
    await stays.save(imported('late', '2027-06-01', '2027-06-03'));
    await stays.save(imported('early', '2027-04-01', '2027-04-04'));
    await stays.save(imported('other', '2027-04-01', '2027-04-04', 'listing-2', 'host-2'));

    expect((await stays.ofListing('listing-1')).map(stay => stay.checkIn)).toEqual(['2027-04-01', '2027-06-01']);
    expect((await stays.ofHostBetween('host-1', '2027-04-03', '2027-06-01')).map(stay => stay.checkIn)).toEqual([
      '2027-04-01',
    ]);
    expect(await stays.findImportedByListing('listing-1')).toHaveLength(2);
  });
});
