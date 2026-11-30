import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Hold, HoldSnapshot } from '@Contexts/Booking/Domain/Hold/Hold';

import { PostgresHoldQueries } from './PostgresHoldQueries';
import { PostgresHolds } from './PostgresHolds';

/**
 * The holds' table and the group of a hold (the group-holds storm): a hold made before groups has none, a group's holds are counted
 * as one stay, and the holds of a group still running are found by its id.
 */
const at = new Date('2027-03-01T10:00:00Z');

const snapshot = (id: string, overrides: Partial<HoldSnapshot> = {}): HoldSnapshot => ({
  id,
  listingId: `listing-${id}`,
  travellerId: 'traveller-1',
  checkIn: '2027-03-02',
  checkOut: '2027-03-05',
  guests: 2,
  expiresAt: '2027-03-01T10:15:00.000Z',
  status: 'held',
  groupId: null,
  version: 0,
  ...overrides,
});

describe('PostgresHolds', () => {
  let database: PostgresDatabase;
  let holds: PostgresHolds;
  beforeEach(async () => {
    database = await openEphemeralDatabase();
    holds = new PostgresHolds(database);
    await database.migrate();
  });
  afterEach(() => database.close());

  it('counts the stays still running: each hold on its own is one, the holds of a group are one together', async () => {
    await holds.save(Hold.fromSnapshot(snapshot('single')));
    for (const id of ['a', 'b', 'c']) await holds.save(Hold.fromSnapshot(snapshot(id, { groupId: 'group-1' })));
    await holds.save(Hold.fromSnapshot(snapshot('ended', { status: 'released', groupId: 'group-2' })));
    await holds.save(Hold.fromSnapshot(snapshot('past', { expiresAt: '2027-03-01T09:00:00.000Z' })));
    await holds.save(Hold.fromSnapshot(snapshot('theirs', { travellerId: 'traveller-2' })));

    expect(await holds.countRunningStaysByTraveller('traveller-1', at)).toBe(2);
  });

  it('finds the holds of a group still running, and keeps the group of each hold', async () => {
    for (const id of ['a', 'b']) await holds.save(Hold.fromSnapshot(snapshot(id, { groupId: 'group-1' })));
    await holds.save(Hold.fromSnapshot(snapshot('used', { groupId: 'group-1', status: 'used' })));
    await holds.save(Hold.fromSnapshot(snapshot('other', { groupId: 'group-2' })));

    expect((await holds.findRunningByGroup('group-1', at)).map(hold => hold.id)).toEqual(['a', 'b']);
    expect((await holds.findById('a'))?.groupId).toBe('group-1');
    expect(
      (await new PostgresHoldQueries(database).findRunningByTraveller('traveller-1', at)).map(view => view.groupId),
    ).toEqual(['group-1', 'group-1', 'group-2']);
  });
});

describe('PostgresHolds migration', () => {
  it('gives a hold made before groups no group, once', async () => {
    const database = await openEphemeralDatabase();
    await database.exec(`
      CREATE SCHEMA IF NOT EXISTS booking;
      CREATE TABLE booking.holds (
        id TEXT NOT NULL PRIMARY KEY,
        listing_id TEXT NOT NULL,
        traveller_id TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      INSERT INTO booking.holds (id, listing_id, traveller_id, check_in, check_out, guests, expires_at, status, version)
      VALUES ('old-hold', 'listing-1', 'traveller-1', '2027-03-02', '2027-03-05', 2, '2027-03-01T10:15:00.000Z', 'held', 1);
    `);

    const holds = new PostgresHolds(database);
    await database.migrate();
    expect((await holds.findById('old-hold'))?.groupId).toBeNull();
    expect(await holds.countRunningStaysByTraveller('traveller-1', at)).toBe(1);

    await database.migrate();
    expect((await holds.findById('old-hold'))?.groupId).toBeNull();
    await database.close();
  });
});
