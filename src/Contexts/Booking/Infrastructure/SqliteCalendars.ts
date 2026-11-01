import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { ICalendarQueries } from '@Contexts/Booking/Application/Ports/ICalendarQueries';
import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';
import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';
import { ListingCalendar, ListingCalendarSnapshot } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';

type CalendarRow = { id: string; listing_id: string; version: number };

/**
 * The calendars in the application's database: one row per listing and its blocked nights, one row per night. The
 * write side saves whole calendars at the version they were read at (ADR 8); the read side answers which nights are
 * blocked, and a search asks whether a stay's nights are all free (ADR 5).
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
    `);
  }

  async load(listingId: string): Promise<ListingCalendar | null> {
    const connection = this.database.connection;
    const row = connection
      .prepare('SELECT id, listing_id, version FROM listing_calendars WHERE listing_id = ?')
      .get(listingId) as CalendarRow | undefined;
    if (!row) return null;

    const nights = connection
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string }[];
    return ListingCalendar.fromSnapshot(
      toSnapshot(
        row,
        nights.map(night => night.night),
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
    const insert = connection.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    for (const night of snapshot.blockedNights) insert.run(snapshot.listingId, night);
    return Result.ok();
  }

  async canGiveNights(listingId: string, checkIn: string, checkOut: string): Promise<boolean> {
    const row = this.database.connection
      .prepare('SELECT COUNT(*) AS blocked FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?')
      .get(listingId, checkIn, checkOut) as { blocked: number };
    return row.blocked === 0;
  }

  async blockedBetween(listingId: string, from: string, to: string): Promise<string[]> {
    const rows = this.database.connection
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ? ORDER BY night')
      .all(listingId, from, to) as { night: string }[];
    return rows.map(row => row.night);
  }
}

function toSnapshot(row: CalendarRow, blockedNights: string[]): ListingCalendarSnapshot {
  return { id: row.id, listingId: row.listing_id, blockedNights, version: row.version };
}
