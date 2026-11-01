import type { DatabaseSync } from 'node:sqlite';
import type { BookingStatus } from './bookings';

/** One change of a booking's state: the state it changed to, who made the change (`null` when nobody did), and when. */
export interface BookingEvent {
  status: BookingStatus;
  by: string | null;
  at: string;
}

/** Keeps one change of a booking's state, as the next entry of its history. */
export function recordBookingEvent(
  database: DatabaseSync,
  bookingId: string,
  event: { status: BookingStatus; by: string | null; at: string },
): void {
  database
    .prepare('INSERT INTO booking_history (booking_id, status, by_account_id, at) VALUES (?, ?, ?, ?)')
    .run(bookingId, event.status, event.by, event.at);
}

/** The history of a booking, the oldest change first. */
export function readBookingHistory(database: DatabaseSync, bookingId: string): BookingEvent[] {
  const rows = database
    .prepare('SELECT status, by_account_id, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
    .all(bookingId) as { status: BookingStatus; by_account_id: string | null; at: string }[];
  return rows.map(row => ({ status: row.status, by: row.by_account_id, at: row.at }));
}
