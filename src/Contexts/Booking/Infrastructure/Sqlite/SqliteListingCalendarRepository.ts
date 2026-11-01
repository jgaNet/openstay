import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type CalendarRow = { id: string; version: number };

/**
 * Calendars in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?),
 * and a second calendar for the same listing is refused by the table's unique key, as a conflict.
 */
export class SqliteListingCalendarRepository implements IListingCalendarRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findByListing(listingId: string): Promise<ListingCalendar | undefined> {
    const row = this.db.writer
      .prepare('SELECT id, version FROM listing_calendars WHERE listing_id = ?')
      .get(listingId) as CalendarRow | undefined;
    if (!row) return undefined;

    const nights = this.db.writer
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as Array<{ night: string }>;
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId,
      blockedNights: nights.map(row => row.night),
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
      const insert = this.db.writer.prepare('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)');
      for (const night of snapshot.blockedNights) insert.run(listingId, night);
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
