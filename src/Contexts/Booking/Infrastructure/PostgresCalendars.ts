import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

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
export class PostgresCalendars implements IListingCalendars, ICalendars, ICalendarQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS booking',
      `CREATE TABLE IF NOT EXISTS booking.listing_calendars (
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL UNIQUE,
        version INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS booking.blocked_nights (
        listing_id TEXT NOT NULL,
        night TEXT NOT NULL,
        PRIMARY KEY (listing_id, night)
      )`,
      `CREATE TABLE IF NOT EXISTS booking.taken_nights (
        listing_id TEXT NOT NULL,
        night TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        hold_until TEXT,
        PRIMARY KEY (listing_id, night)
      )`,
      // A database made before requests existed holds only confirmed bookings: their nights have no end (ADR 8).
      'ALTER TABLE booking.taken_nights ADD COLUMN IF NOT EXISTS hold_until TEXT',
    );
  }

  async load(listingId: string): Promise<ListingCalendar | null> {
    const { rows } = await this.database.query<CalendarRow>(
      'SELECT id, listing_id, version FROM booking.listing_calendars WHERE listing_id = $1',
      [listingId],
    );
    const row = rows[0];
    if (!row) return null;

    const blocked = await this.database.query<{ night: string }>(
      'SELECT night FROM booking.blocked_nights WHERE listing_id = $1 ORDER BY night COLLATE "C"',
      [listingId],
    );
    const taken = await this.database.query<{ night: string; booking_id: string; hold_until: string | null }>(
      'SELECT night, booking_id, hold_until FROM booking.taken_nights WHERE listing_id = $1 ORDER BY night COLLATE "C"',
      [listingId],
    );
    return ListingCalendar.fromSnapshot(
      toSnapshot(
        row,
        blocked.rows.map(night => night.night),
        taken.rows.map(night => ({ night: night.night, bookingId: night.booking_id, holdUntil: night.hold_until })),
      ),
    );
  }

  async save(calendar: ListingCalendar): Promise<IResult<unknown>> {
    const snapshot = calendar.toSnapshot();
    const db = this.database;

    if (snapshot.version === 0) {
      // A calendar of this listing was made by another writer since it was read: that is a lost race, not a crash.
      const inserted = await db.query(
        'INSERT INTO booking.listing_calendars (id, listing_id, version) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [snapshot.id, snapshot.listingId, snapshot.version + 1],
      );
      if (inserted.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The calendar changed since it was read'));
      }
    } else {
      const updated = await db.query(
        'UPDATE booking.listing_calendars SET version = $1 WHERE id = $2 AND version = $3',
        [snapshot.version + 1, snapshot.id, snapshot.version],
      );
      if (updated.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The calendar changed since it was read'));
      }
    }

    await db.query('DELETE FROM booking.blocked_nights WHERE listing_id = $1', [snapshot.listingId]);
    for (const night of snapshot.blockedNights) {
      await db.query('INSERT INTO booking.blocked_nights (listing_id, night) VALUES ($1, $2)', [
        snapshot.listingId,
        night,
      ]);
    }

    await db.query('DELETE FROM booking.taken_nights WHERE listing_id = $1', [snapshot.listingId]);
    for (const taken of snapshot.takenNights) {
      await db.query(
        'INSERT INTO booking.taken_nights (listing_id, night, booking_id, hold_until) VALUES ($1, $2, $3, $4)',
        [snapshot.listingId, taken.night, taken.bookingId, taken.holdUntil],
      );
    }
    return Result.ok();
  }

  async canGiveNights(listingId: string, checkIn: string, checkOut: string, at: string): Promise<boolean> {
    const { rows } = await this.database.query<{ unavailable: number }>(
      `SELECT
         (SELECT COUNT(*) FROM booking.blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3) +
         (SELECT COUNT(*) FROM booking.taken_nights WHERE listing_id = $1 AND night >= $2 AND night < $3
            AND (hold_until IS NULL OR hold_until > $4)) AS unavailable`,
      [listingId, checkIn, checkOut, at],
    );
    return rows[0].unavailable === 0;
  }

  async unavailableBetween(listingId: string, from: string, to: string, at: string): Promise<string[]> {
    const { rows } = await this.database.query<{ night: string }>(
      `SELECT night FROM (
         SELECT night FROM booking.blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3
         UNION
         SELECT night FROM booking.taken_nights WHERE listing_id = $1 AND night >= $2 AND night < $3
           AND (hold_until IS NULL OR hold_until > $4)
       ) unavailable ORDER BY night COLLATE "C"`,
      [listingId, from, to, at],
    );
    return rows.map(row => row.night);
  }

  async nightCountsBetween(listingId: string, from: string, to: string): Promise<NightCounts> {
    const { rows } = await this.database.query<{ blocked: number; confirmed: number }>(
      `SELECT
         (SELECT COUNT(*) FROM booking.blocked_nights WHERE listing_id = $1 AND night >= $2 AND night < $3) AS blocked,
         (SELECT COUNT(*) FROM booking.taken_nights WHERE listing_id = $1 AND night >= $2 AND night < $3
            AND hold_until IS NULL) AS confirmed`,
      [listingId, from, to],
    );
    return { blocked: rows[0].blocked, confirmed: rows[0].confirmed };
  }
}

function toSnapshot(
  row: CalendarRow,
  blockedNights: string[],
  takenNights: ListingCalendarSnapshot['takenNights'],
): ListingCalendarSnapshot {
  return { id: row.id, listingId: row.listing_id, blockedNights, takenNights, version: row.version };
}
