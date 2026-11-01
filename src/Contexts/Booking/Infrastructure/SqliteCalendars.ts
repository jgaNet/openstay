import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { ICalendarQueries, NightCounts } from '@Contexts/Booking/Application/Ports/ICalendarQueries';
import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { ListingCalendar, ListingCalendarSnapshot } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

type CalendarRow = { id: string; listing_id: string; version: number };

/**
 * The calendars in the application's database: one row per listing, its blocked nights (one row per night), and the nights
 * its bookings hold, each with the booking that holds it and when that hold ends (ADR 5, ADR 7, ADR 8). The write side saves
 * whole calendars at the version they were read at (ADR 8); the read side answers which nights are unavailable at a time, and
 * a search asks whether a stay's nights are all free at that time. A hold with no end (`hold_until` null) is a confirmed booking's.
 */
export class SqliteCalendars implements IListingCalendars, ICalendars, ICalendarQueries {
  constructor(private database: SqliteDatabase) {
    const connection = database.connection;
    connection.exec(`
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
        hold_until TEXT,
        PRIMARY KEY (listing_id, night)
      );
    `);

    // A database made before requests existed holds only confirmed bookings: their nights have no end (ADR 8).
    const columns = (connection.prepare('PRAGMA table_info(taken_nights)').all() as { name: string }[]).map(
      c => c.name,
    );
    if (!columns.includes('hold_until')) {
      connection.exec('ALTER TABLE taken_nights ADD COLUMN hold_until TEXT;');
    }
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
      .prepare('SELECT night, booking_id, hold_until FROM taken_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string; booking_id: string; hold_until: string | null }[];
    return ListingCalendar.fromSnapshot(
      toSnapshot(
        row,
        blocked.map(night => night.night),
        taken.map(night => ({ night: night.night, bookingId: night.booking_id, holdUntil: night.hold_until })),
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
    const insertTaken = connection.prepare(
      'INSERT INTO taken_nights (listing_id, night, booking_id, hold_until) VALUES (?, ?, ?, ?)',
    );
    for (const taken of snapshot.takenNights) {
      insertTaken.run(snapshot.listingId, taken.night, taken.bookingId, taken.holdUntil);
    }
    return Result.ok();
  }

  async canGiveNights(listingId: string, checkIn: string, checkOut: string, at: string): Promise<boolean> {
    const row = this.database.connection
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?) +
           (SELECT COUNT(*) FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
              AND (hold_until IS NULL OR hold_until > ?)) AS unavailable`,
      )
      .get(listingId, checkIn, checkOut, listingId, checkIn, checkOut, at) as { unavailable: number };
    return row.unavailable === 0;
  }

  async unavailableBetween(listingId: string, from: string, to: string, at: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
         UNION
         SELECT night FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
           AND (hold_until IS NULL OR hold_until > ?)
         ORDER BY night`,
      )
      .all(listingId, from, to, listingId, from, to, at) as { night: string }[];
    return rows.map(row => row.night);
  }

  async nightCountsBetween(listingId: string, from: string, to: string): Promise<NightCounts> {
    const row = this.database.connection
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?) AS blocked,
           (SELECT COUNT(*) FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
              AND hold_until IS NULL) AS confirmed`,
      )
      .get(listingId, from, to, listingId, from, to) as { blocked: number; confirmed: number };
    return { blocked: row.blocked, confirmed: row.confirmed };
  }
}

function toSnapshot(
  row: CalendarRow,
  blockedNights: string[],
  takenNights: ListingCalendarSnapshot['takenNights'],
): ListingCalendarSnapshot {
  return { id: row.id, listingId: row.listing_id, blockedNights, takenNights, version: row.version };
}
