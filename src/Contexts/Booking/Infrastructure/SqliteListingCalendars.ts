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
    held_until TEXT,
    held_for TEXT,
    PRIMARY KEY (listing_id, night)
  );
`;

/** The holds came after the first bookings: a night taken before them is confirmed, so it gets no hold, which is NULL. */
const HELD_UNTIL_COLUMN = `ALTER TABLE booked_nights ADD COLUMN held_until TEXT;`;

/** The traveller's holds came after: a night taken before them is no traveller's hold, which is NULL. */
const HELD_FOR_COLUMN = `ALTER TABLE booked_nights ADD COLUMN held_for TEXT;`;

type Row = { id: string; listing_id: string; host_id: string; version: number };

/**
 * The calendars in the database: one row per listing, a row per blocked night, and a row per night taken. The version is
 * the optimistic-concurrency check: a calendar read at version n is stored at n + 1 only if its row is still at n,
 * so the nights taken are written whole with it, in the same transaction.
 */
export class SqliteListingCalendars implements IListingCalendarRepository {
  constructor(private readonly database: SqliteDatabase) {
    const { connection } = database;
    connection.exec(CALENDARS_SCHEMA);
    const columns = (connection.prepare('PRAGMA table_info(booked_nights)').all() as { name: string }[]).map(
      c => c.name,
    );
    if (!columns.includes('held_until')) connection.exec(HELD_UNTIL_COLUMN);
    if (!columns.includes('held_for')) connection.exec(HELD_FOR_COLUMN);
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
      .prepare('SELECT night, booking_id, held_until, held_for FROM booked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string; booking_id: string; held_until: string | null; held_for: string | null }[];
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId: row.listing_id,
      hostId: row.host_id,
      blockedNights: nights.map(each => each.night),
      bookedNights: booked.map(each => ({
        night: each.night,
        bookingId: each.booking_id,
        heldUntil: each.held_until,
        heldFor: each.held_for,
      })),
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

    // The version check above made this write the only one of its calendar: the nights are written whole, so a hold
    // that was freed, declined or kept is written as the calendar now says it is.
    connection.prepare('DELETE FROM blocked_nights WHERE listing_id = ?').run(s.listingId);
    const block = connection.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    for (const night of s.blockedNights) block.run(s.listingId, night);

    connection.prepare('DELETE FROM booked_nights WHERE listing_id = ?').run(s.listingId);
    const take = connection.prepare(
      'INSERT INTO booked_nights (listing_id, night, booking_id, held_until, held_for) VALUES (?, ?, ?, ?, ?)',
    );
    for (const each of s.bookedNights)
      take.run(s.listingId, each.night, each.bookingId, each.heldUntil, each.heldFor ?? null);
    return Result.ok();
  }
}
