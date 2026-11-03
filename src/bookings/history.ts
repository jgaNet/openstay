import type { Database } from '../database';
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
export async function recordBookingEvent(
  database: Database,
  bookingId: string,
  event: { status: BookingEventStatus; by: string | null; at: string },
): Promise<void> {
  await database.run('INSERT INTO booking_history (booking_id, status, by_account_id, at) VALUES (?, ?, ?, ?)', [
    bookingId,
    event.status,
    event.by,
    event.at,
  ]);
}

/** The history of a booking, the oldest change first. */
export async function readBookingHistory(database: Database, bookingId: string): Promise<BookingEvent[]> {
  const rows = await database.all<{ status: BookingEventStatus; by_account_id: string | null; at: string }>(
    'SELECT status, by_account_id, at FROM booking_history WHERE booking_id = ? ORDER BY seq',
    [bookingId],
  );
  return rows.map(row => ({ status: row.status, by: row.by_account_id, at: row.at }));
}
