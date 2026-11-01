import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { SqliteBookings } from '@Contexts/Booking/Infrastructure/SqliteBookings';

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
