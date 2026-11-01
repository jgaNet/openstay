import type { DatabaseSync } from 'node:sqlite';
import type { BookingStatus } from './bookings';

/**
 * A step of a booking's history: a state the booking went to, or `changed`, when its traveller changed the dates of a
 * confirmed booking. A change keeps the booking confirmed, so its state is not what it went to.
 */
export type BookingEventStatus = BookingStatus | 'changed';

/** One change of a booking's state: the state it changed to, who made the change (`null` when nobody did), and when. */
export interface BookingEvent {
  status: BookingEventStatus;
  by: string | null;
  at: string;
}

/** Keeps one change of a booking's state, as the next entry of its history. */
export function recordBookingEvent(
  database: DatabaseSync,
  bookingId: string,
  event: { status: BookingEventStatus; by: string | null; at: string },
): void {
  database
    .prepare('INSERT INTO booking_history (booking_id, status, by_account_id, at) VALUES (?, ?, ?, ?)')
    .run(bookingId, event.status, event.by, event.at);
}

/** The history of a booking, the oldest change first. */
export function readBookingHistory(database: DatabaseSync, bookingId: string): BookingEvent[] {
  const rows = database
    .prepare('SELECT status, by_account_id, at FROM booking_history WHERE booking_id = ? ORDER BY seq')
    .all(bookingId) as { status: BookingEventStatus; by_account_id: string | null; at: string }[];
  return rows.map(row => ({ status: row.status, by: row.by_account_id, at: row.at }));
}
