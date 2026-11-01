import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { ICalendarQueries } from '@Contexts/Booking/Application/Ports/ICalendarQueries';
import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { ListingCalendar, ListingCalendarSnapshot } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

type CalendarRow = { id: string; listing_id: string; version: number };

/**
 * The calendars in the application's database: one row per listing, its blocked nights (one row per night), and the nights
 * its bookings took with the booking that holds each (ADR 5 and ADR 7). The write side saves whole calendars at the version
 * they were read at (ADR 8); the read side answers which nights are unavailable, and a search asks whether a stay's nights
 * are all free.
 */
export class SqliteCalendars implements IListingCalendars, ICalendars, ICalendarQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS listing_calendars (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL UNIQUE,
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS blocked_nights (
        listing_id TEXT NOT NULL,
        night TEXT NOT NULL,
        PRIMARY KEY (listing_id, night)
      );
      CREATE TABLE IF NOT EXISTS taken_nights (
        listing_id TEXT NOT NULL,
        night TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        PRIMARY KEY (listing_id, night)
      );
    `);
  }

  async load(listingId: string): Promise<ListingCalendar | null> {
    const connection = this.database.connection;
    const row = connection
      .prepare('SELECT id, listing_id, version FROM listing_calendars WHERE listing_id = ?')
      .get(listingId) as CalendarRow | undefined;
    if (!row) return null;

    const blocked = connection
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string }[];
    const taken = connection
      .prepare('SELECT night, booking_id FROM taken_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string; booking_id: string }[];
    return ListingCalendar.fromSnapshot(
      toSnapshot(
        row,
        blocked.map(night => night.night),
        taken.map(night => ({ night: night.night, bookingId: night.booking_id })),
      ),
    );
  }

  async save(calendar: ListingCalendar): Promise<IResult<unknown>> {
    const snapshot = calendar.toSnapshot();
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      try {
        connection
          .prepare('INSERT INTO listing_calendars (id, listing_id, version) VALUES (?, ?, ?)')
          .run(snapshot.id, snapshot.listingId, snapshot.version + 1);
      } catch {
        // A calendar of this listing was made by another writer since it was read: that is a lost race, not a crash.
        return Result.fail(new ConcurrencyConflictException('Booking', 'The calendar changed since it was read'));
      }
    } else {
      const updated = connection
        .prepare('UPDATE listing_calendars SET version = ? WHERE id = ? AND version = ?')
        .run(snapshot.version + 1, snapshot.id, snapshot.version);
      if (updated.changes === 0) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The calendar changed since it was read'));
      }
    }

    connection.prepare('DELETE FROM blocked_nights WHERE listing_id = ?').run(snapshot.listingId);
    const insertBlocked = connection.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    for (const night of snapshot.blockedNights) insertBlocked.run(snapshot.listingId, night);

    connection.prepare('DELETE FROM taken_nights WHERE listing_id = ?').run(snapshot.listingId);
    const insertTaken = connection.prepare('INSERT INTO taken_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const taken of snapshot.takenNights) insertTaken.run(snapshot.listingId, taken.night, taken.bookingId);
    return Result.ok();
  }

  async canGiveNights(listingId: string, checkIn: string, checkOut: string): Promise<boolean> {
    const row = this.database.connection
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?) +
           (SELECT COUNT(*) FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?) AS unavailable`,
      )
      .get(listingId, checkIn, checkOut, listingId, checkIn, checkOut) as { unavailable: number };
    return row.unavailable === 0;
  }

  async unavailableBetween(listingId: string, from: string, to: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
         UNION
         SELECT night FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
         ORDER BY night`,
      )
      .all(listingId, from, to, listingId, from, to) as { night: string }[];
    return rows.map(row => row.night);
  }
}

function toSnapshot(
  row: CalendarRow,
  blockedNights: string[],
  takenNights: ListingCalendarSnapshot['takenNights'],
): ListingCalendarSnapshot {
  return { id: row.id, listingId: row.listing_id, blockedNights, takenNights, version: row.version };
}
