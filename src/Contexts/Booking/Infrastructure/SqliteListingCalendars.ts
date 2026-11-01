import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';

export const CALENDARS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS listing_calendars (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blocked_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    PRIMARY KEY (listing_id, night)
  );
`;

type Row = { id: string; listing_id: string; host_id: string; version: number };

/**
 * The calendars in the database: one row per listing, and a row per blocked night. The version is the
 * optimistic-concurrency check (ADR 8): a calendar read at version n is stored at n + 1 only if its row is still at n.
 */
export class SqliteListingCalendars implements IListingCalendarRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(CALENDARS_SCHEMA);
  }

  async findByListing(listingId: string): Promise<ListingCalendar | null> {
    const { connection } = this.database;
    const row = connection.prepare('SELECT * FROM listing_calendars WHERE listing_id = ?').get(listingId) as
      Row | undefined;
    if (!row) return null;

    const nights = connection
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string }[];
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      hostId: row.host_id,
      blockedNights: nights.map(each => each.night),
      version: row.version,
    });
  }

  async save(calendar: ListingCalendar): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = calendar.toSnapshot();
    const conflict = () =>
      Result.fail(
        new ConcurrencyConflictException('Booking', 'The calendar changed since it was read', {
          listingId: s.listingId,
        }),
      );

    if (calendar.version === 0) {
      try {
        connection
          .prepare('INSERT INTO listing_calendars (id, listing_id, host_id, version) VALUES (?, ?, ?, 1)')
          .run(s.id, s.listingId, s.hostId);
      } catch (error) {
        // Two first blocks of one listing race on its one row; the second is a conflict, re-decided on the first's calendar.
        if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return conflict();
        throw error;
      }
    } else {
      const { changes } = connection
        .prepare('UPDATE listing_calendars SET version = ? WHERE listing_id = ? AND version = ?')
        .run(calendar.version + 1, s.listingId, calendar.version);
      if (changes === 0) return conflict();
    }

    connection.prepare('DELETE FROM blocked_nights WHERE listing_id = ?').run(s.listingId);
    const insert = connection.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    for (const night of s.blockedNights) insert.run(s.listingId, night);
    return Result.ok();
  }
}
