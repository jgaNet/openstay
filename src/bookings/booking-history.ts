import type { DatabaseSync } from 'node:sqlite';
import type { BookingStatus } from './booking';

/**
 * One change of a booking's state: the status it became, the account that made the change (`null` when nobody did, as
 * for an expiry, or a stay confirmed at once), and when it was made.
 */
export interface HistoryEntry {
  readonly status: BookingStatus;
  readonly by: string | null;
  readonly at: string;
}

interface HistoryRow {
  status: BookingStatus;
  by_account_id: string | null;
  at: string;
}

/**
 * Appends a change to the history of a booking. Call it inside the write transaction that makes the change, so that the
 * change and its entry are kept or undone together.
 */
export function recordChange(
  db: DatabaseSync,
  bookingId: string,
  status: BookingStatus,
  by: string | null,
  at: string,
): void {
  db.prepare('INSERT INTO booking_history (booking_id, status, by_account_id, at) VALUES (?, ?, ?, ?)').run(
    bookingId,
    status,
    by,
    at,
  );
}

/** The changes of a booking, the oldest first, in the order they were made. */
export function historyOf(db: DatabaseSync, bookingId: string): HistoryEntry[] {
  const rows = db
    .prepare('SELECT status, by_account_id, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
    .all(bookingId) as unknown as HistoryRow[];
  return rows.map(row => ({ status: row.status, by: row.by_account_id, at: row.at }));
}
