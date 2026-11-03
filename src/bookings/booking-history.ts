import type { Database } from '../database';
import type { BookingStatus } from './booking';

/**
 * What a change in a history says: the status a booking became, or `changed`, whose dates were changed by its traveller
 * and which leaves its status as it was.
 */
export type HistoryStatus = BookingStatus | 'changed';

/**
 * One change of a booking's state: what it became, the account that made the change (`null` when nobody did, as for an
 * expiry, or a stay confirmed at once), and when it was made.
 */
export interface HistoryEntry {
  readonly status: HistoryStatus;
  readonly by: string | null;
  readonly at: string;
}

interface HistoryRow {
  status: HistoryStatus;
  by_account_id: string | null;
  at: string;
}

/**
 * Appends a change to the history of a booking. Call it inside the write transaction that makes the change, so that the
 * change and its entry are kept or undone together.
 */
export async function recordChange(
  db: Database,
  bookingId: string,
  status: HistoryStatus,
  by: string | null,
  at: string,
): Promise<void> {
  await db.run('INSERT INTO booking_history (booking_id, status, by_account_id, at) VALUES ($1, $2, $3, $4)', [
    bookingId,
    status,
    by,
    at,
  ]);
}

/** The changes of a booking, the oldest first, in the order they were made. */
export async function historyOf(db: Database, bookingId: string): Promise<HistoryEntry[]> {
  const rows = await db.all<HistoryRow>(
    'SELECT status, by_account_id, at FROM booking_history WHERE booking_id = $1 ORDER BY seq',
    [bookingId],
  );
  return rows.map(row => ({ status: row.status, by: row.by_account_id, at: row.at }));
}
