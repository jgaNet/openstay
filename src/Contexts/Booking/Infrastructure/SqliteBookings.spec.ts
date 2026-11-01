import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { SqliteBookings } from '@Contexts/Booking/Infrastructure/SqliteBookings';
import { SqliteQuotes } from '@Contexts/Booking/Infrastructure/SqliteQuotes';

const CREATED = '2026-11-01T00:00:00.000Z';

/** A booking as the database held it before its history was kept: one row, no change of state recorded. */
function insertBeforeHistory(
  database: SqliteDatabase,
  row: { id: string; status: string; cancelledBy?: string; cancelledAt?: string },
): void {
  database.connection
    .prepare(
      `INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines,
        total, cancellation_policy, status, expires_at, cancelled_by, cancelled_at, refundable, refund_owed,
        idempotency_key, created_at, version)
       VALUES (?, 'q', 'loft', 'tomas', 'ines', '2027-01-10', '2027-01-12', 2, 2, '[]', 1000, 'moderate', ?, NULL, ?, ?,
        NULL, 0, NULL, ?, 2)`,
    )
    .run(row.id, row.status, row.cancelledBy ?? null, row.cancelledAt ?? null, CREATED);
}

describe('SqliteBookings: the history of bookings made before it was kept (ADR 10)', () => {
  it('gives each such booking one entry, the state it is in, and gives none twice', async () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    insertBeforeHistory(database, { id: 'confirmed-1', status: 'confirmed' });
    insertBeforeHistory(database, { id: 'declined-1', status: 'declined' });
    insertBeforeHistory(database, {
      id: 'cancelled-1',
      status: 'cancelled',
      cancelledBy: 'traveller',
      cancelledAt: '2026-11-03T00:00:00.000Z',
    });

    const bookings = new SqliteBookings(database);
    expect(await bookings.historyOf('confirmed-1')).toEqual([{ status: 'confirmed', by: null, at: CREATED }]);
    expect(await bookings.historyOf('declined-1')).toEqual([{ status: 'declined', by: 'ines', at: CREATED }]);
    expect(await bookings.historyOf('cancelled-1')).toEqual([
      { status: 'cancelled', by: 'tomas', at: '2026-11-03T00:00:00.000Z' },
    ]);

    new SqliteBookings(database);
    expect(await bookings.historyOf('confirmed-1')).toHaveLength(1);
  });
});

describe('SqliteBookings: the conditions of bookings made before they were kept (ADR 29)', () => {
  const HOUSE = '{"pets":false,"smoking":false,"events":false,"checkInFrom":"15:00","checkOutBefore":"11:00"}';
  const LINES = '[{"label":"Nights","for":"host","amount":24000}]';

  /** A quote the module made before versions were kept: the stay it was given for, and when it was given. */
  function insertQuote(database: SqliteDatabase): void {
    database.connection
      .prepare(
        `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
          cancellation_policy, house_rules, created_at, valid_until)
         VALUES ('q-old', 'tomas', 'loft', '2027-01-10', '2027-01-12', 2, 2, ?, 24000, 'moderate', ?, ?, ?)`,
      )
      .run(LINES, HOUSE, CREATED, '2026-11-02T00:00:00.000Z');
  }

  /** A booking changed by its traveller before versions were kept: its stay is now the one it was changed to. */
  function insertChanged(database: SqliteDatabase): void {
    database.connection
      .prepare(
        `INSERT INTO bookings (id, quote_id, listing_id, traveller_id, host_id, check_in, check_out, guests, nights, lines,
          total, cancellation_policy, status, created_at, version, house_rules)
         VALUES ('changed-1', 'q-old', 'loft', 'tomas', 'ines', '2027-02-01', '2027-02-02', 2, 1, ?, 12000, 'moderate',
          'confirmed', ?, 2, ?)`,
      )
      .run(LINES, CREATED, HOUSE);
    database.connection
      .prepare(
        "INSERT INTO booking_history (booking_id, status, by_account, at) VALUES ('changed-1', 'changed', 'tomas', ?)",
      )
      .run('2026-11-05T00:00:00.000Z');
  }

  it('gives a booking its first version from the quote it was booked from, and a changed one its latest, once', async () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteQuotes(database);
    new SqliteBookings(database);
    insertQuote(database);
    insertBeforeHistory(database, { id: 'plain-1', status: 'confirmed' });
    insertChanged(database);

    const bookings = new SqliteBookings(database);
    const changed = await bookings.conditionsOf('changed-1');
    expect(changed.map(v => [v.version, v.since, v.by, v.checkIn, v.checkOut])).toEqual([
      [1, CREATED, 'tomas', '2027-01-10', '2027-01-12'],
      [2, '2026-11-05T00:00:00.000Z', 'tomas', '2027-02-01', '2027-02-02'],
    ]);
    expect(await bookings.conditionsOf('plain-1')).toEqual([
      expect.objectContaining({ version: 1, since: CREATED, by: 'tomas', checkIn: '2027-01-10' }),
    ]);

    new SqliteBookings(database);
    expect(await bookings.conditionsOf('changed-1')).toHaveLength(2);
    expect(await bookings.conditionsOf('plain-1')).toHaveLength(1);
  });

  it('gives a booking its own row as its first version when no quote is kept, and changes nothing else', async () => {
    const database = new SqliteDatabase(':memory:');
    new SqliteBookings(database);
    insertBeforeHistory(database, { id: 'plain-1', status: 'declined' });

    const bookings = new SqliteBookings(database);
    expect(await bookings.conditionsOf('plain-1')).toEqual([
      expect.objectContaining({ version: 1, since: CREATED, by: 'tomas', checkIn: '2027-01-10', total: 1000 }),
    ]);
    expect(await bookings.conditionsOf('nobody')).toEqual([]);
  });
});
