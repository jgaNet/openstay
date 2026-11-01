import type { DatabaseSync } from 'node:sqlite';
import type { BookingStatus } from './bookings';

/**
 * One change of a booking's state: the state it changed to, the account that made the change (`null` when nobody
 * did), and when it happened.
 */
export interface HistoryEntry {
  status: BookingStatus;
  by: string | null;
  at: string;
}

/** Writes a change of a booking's state to its history. Call it in the transaction that makes the change. */
export function recordStatus(
  database: DatabaseSync,
  bookingId: string,
  status: BookingStatus,
  by: string | null,
  at: string,
): void {
  database
    .prepare('INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)')
    .run(bookingId, status, by, at);
}

/** The history of a booking, the oldest change first. */
export function historyOf(database: DatabaseSync, bookingId: string): HistoryEntry[] {
  const rows = database
    .prepare('SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
    .all(bookingId) as unknown as { status: BookingStatus; by_account: string | null; at: string }[];
  return rows.map(row => ({ status: row.status, by: row.by_account, at: row.at }));
}
