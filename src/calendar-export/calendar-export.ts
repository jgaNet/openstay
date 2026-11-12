import type { Database } from '../database';
import { DAY_MS, dateText } from '../dates';
import { calendarFile, CalendarEvent, icalStamp, nightRuns, dayAfter } from './ical';

interface BookingRow {
  id: string;
  check_in: string;
  check_out: string;
  status: string;
  expires_at: string | null;
}

/**
 * The calendar file of a listing (request 95): one event per booking that holds its nights (confirmed, or a request still waiting
 * for its host) and one per run of consecutive nights the host blocked whose last night is today or later. It is read from what
 * is stored at the time it is asked for and stored nothing: a request whose time has passed, or a run that has ended, is simply
 * not in it. A booking keeps its UID across a change of its dates, as it is its booking's id.
 */
export class CalendarExport {
  constructor(private readonly database: Database) {}

  /** The calendar file of the listing as it stands at `now` (milliseconds), with the events in date order. */
  async fileFor(listingId: string, now: number): Promise<string> {
    const today = dateText(Math.floor(now / DAY_MS) * DAY_MS);
    const bookings = await this.bookingEvents(listingId, now);
    const blocked = await this.blockedEvents(listingId, today);
    const events = [...bookings, ...blocked].sort(
      (a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid),
    );
    return calendarFile(events, icalStamp(now));
  }

  /** The bookings that hold their nights at `now`: confirmed ones, and requests whose time has not yet passed. */
  private async bookingEvents(listingId: string, now: number): Promise<CalendarEvent[]> {
    const rows = (await this.database
      .prepare(
        `SELECT id, check_in, check_out, status, expires_at FROM bookings
          WHERE listing_id = ? AND status IN ('confirmed', 'requested')`,
      )
      .all(listingId)) as unknown as BookingRow[];
    return rows
      .filter(row => row.status === 'confirmed' || Date.parse(row.expires_at ?? '') > now)
      .map(row => ({
        uid: `${row.id}@openstay`,
        start: row.check_in,
        end: row.check_out,
        summary: 'Booked' as const,
      }));
  }

  /** One event per run of blocked nights that ends today or later. */
  private async blockedEvents(listingId: string, today: string): Promise<CalendarEvent[]> {
    const rows = (await this.database
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ?')
      .all(listingId)) as unknown as { night: string }[];
    return nightRuns(
      rows.map(row => row.night),
      today,
    ).map(run => ({
      uid: `blocked-${listingId}-${run.first}@openstay`,
      start: run.first,
      end: dayAfter(run.last),
      summary: 'Blocked' as const,
    }));
  }
}
