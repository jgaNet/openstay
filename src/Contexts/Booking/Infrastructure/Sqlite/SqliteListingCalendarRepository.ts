import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type CalendarRow = { id: string; version: number };

/**
 * Calendars in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?),
 * and a second calendar for the same listing, or a night taken twice, is refused by a unique key, as a conflict.
 */
export class SqliteListingCalendarRepository implements IListingCalendarRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByListing(listingId: string): Promise<ListingCalendar | undefined> {
    const row = this.db.writer
      .prepare('SELECT id, version FROM listing_calendars WHERE listing_id = ?')
      .get(listingId) as CalendarRow | undefined;
    if (!row) return undefined;

    const blocked = this.db.writer
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as Array<{ night: string }>;
    const taken = this.db.writer
      .prepare('SELECT night, booking_id, held_until, holder_id FROM taken_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as Array<{
      night: string;
      booking_id: string;
      held_until: string | null;
      holder_id: string | null;
    }>;
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId,
      blockedNights: blocked.map(row => row.night),
      takenNights: taken.map(row => ({
        night: row.night,
        bookingId: row.booking_id,
        heldUntil: row.held_until ?? undefined,
        holderId: row.holder_id ?? undefined,
      })),
      version: Number(row.version),
    });
  }

  async save(calendar: ListingCalendar): Promise<IResult<unknown>> {
    const snapshot = calendar.toSnapshot();
    const { id, listingId, version } = snapshot;
    try {
      if (version === 0) {
        this.db.writer
          .prepare('INSERT INTO listing_calendars (id, listing_id, version) VALUES (?, ?, ?)')
          .run(id, listingId, 1);
      } else {
        const { changes } = this.db.writer
          .prepare('UPDATE listing_calendars SET version = ? WHERE id = ? AND version = ?')
          .run(version + 1, id, version);
        if (Number(changes) === 0) return conflict(listingId);
      }

      this.db.writer.prepare('DELETE FROM blocked_nights WHERE listing_id = ?').run(listingId);
      const insertBlocked = this.db.writer.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
      for (const night of snapshot.blockedNights) insertBlocked.run(listingId, night);

      this.db.writer.prepare('DELETE FROM taken_nights WHERE listing_id = ?').run(listingId);
      const insertTaken = this.db.writer.prepare(
        'INSERT INTO taken_nights (listing_id, night, booking_id, held_until, holder_id) VALUES (?, ?, ?, ?, ?)',
      );
      for (const taken of snapshot.takenNights) {
        insertTaken.run(listingId, taken.night, taken.bookingId, taken.heldUntil ?? null, taken.holderId ?? null);
      }
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(listingId);
      return Result.fail(error);
    }
  }
}

function conflict(listingId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Booking', 'The calendar changed since it was read', { listingId }),
  );
}
