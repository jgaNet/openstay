import type { Database } from '../database';
import type { BookingStatus } from './bookings';

/**
 * What a history entry records: a state a booking changed to, or `changed` when its dates were changed while it stayed
 * confirmed. The booking's own status is never `changed`.
 */
export type HistoryStatus = BookingStatus | 'changed';

/**
 * One change of a booking: the state it changed to (or its dates changed, `changed`), the account that made the change
 * (`null` when nobody did), and when it happened.
 */
export interface HistoryEntry {
  status: HistoryStatus;
  by: string | null;
  at: string;
}

/** Writes a change of a booking to its history. Call it in the transaction that makes the change. */
export async function recordStatus(
  database: Database,
  bookingId: string,
  status: HistoryStatus,
  by: string | null,
  at: string,
): Promise<void> {
  await database
    .prepare('INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)')
    .run(bookingId, status, by, at);
}

/** The history of a booking, the oldest change first. */
export async function historyOf(database: Database, bookingId: string): Promise<HistoryEntry[]> {
  const rows = await database
    .prepare('SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
    .all<{ status: HistoryStatus; by_account: string | null; at: string }>(bookingId);
  return rows.map(row => ({ status: row.status, by: row.by_account, at: row.at }));
}
