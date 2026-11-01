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
  CREATE TABLE IF NOT EXISTS booked_nights (
    listing_id TEXT NOT NULL,
    night TEXT NOT NULL,
    booking_id TEXT NOT NULL,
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
    const booked = connection
      .prepare('SELECT night, booking_id FROM booked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string; booking_id: string }[];
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      hostId: row.host_id,
      blockedNights: nights.map(each => each.night),
      bookedNights: booked.map(each => ({ night: each.night, bookingId: each.booking_id })),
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

    // A night taken is never freed: only the nights this calendar did not read are written. The row is unique, so a
    // night another writer took meanwhile is a conflict even where the version check could not see it.
    const stored = new Set(
      (
        connection.prepare('SELECT night FROM booked_nights WHERE listing_id = ?').all(s.listingId) as {
          night: string;
        }[]
      ).map(each => each.night),
    );
    const take = connection.prepare('INSERT INTO booked_nights (listing_id, night, booking_id) VALUES (?, ?, ?)');
    for (const { night, bookingId } of s.bookedNights.filter(each => !stored.has(each.night))) {
      try {
        take.run(s.listingId, night, bookingId);
      } catch (error) {
        if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return conflict();
        throw error;
      }
    }
    return Result.ok();
  }
}
