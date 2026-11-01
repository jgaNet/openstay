import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';

import { ListingCalendar } from '@Contexts/Booking/Domain/Calendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/Calendar/Ports/IListingCalendarRepository';
import { calendarTables } from '@Contexts/Booking/Infrastructure/SqliteCalendarStore';

/**
 * The listings' calendars in SQLite (ADR 2). A save joins the unit of work's transaction, so the calendar
 * is stored with the facts it recorded or not at all; the version is checked when asked, and again by the
 * write itself at commit (UPDATE ... WHERE version = ?, or an INSERT that one listing's UNIQUE refuses).
 */
export class SqliteListingCalendarRepository implements IListingCalendarRepository {
  constructor(private readonly source: SqliteDataSource) {
    calendarTables(source);
  }

  async findByListing(listingId: string): Promise<ListingCalendar | null> {
    const row = this.source.database
      .prepare('SELECT id, version FROM listing_calendars WHERE listing_id = ?')
      .get(listingId) as { id: string; version: number } | undefined;
    if (!row) return null;
    const nights = this.source.database
      .prepare('SELECT night, reason, booking_id, held_until FROM calendar_nights WHERE listing_id = ? ORDER BY night')
      .all(listingId) as { night: string; reason: string; booking_id: string | null; held_until: string | null }[];
    return ListingCalendar.fromSnapshot({
      id: row.id,
      listingId,
      blocked: nights.filter(({ reason }) => reason === 'blocked').map(({ night }) => night),
      booked: nights
        .filter(({ reason }) => reason === 'booked')
        .map(({ night, booking_id, held_until }) => ({ night, bookingId: booking_id ?? '', heldUntil: held_until })),
      version: row.version,
    });
  }

  async save(calendar: ListingCalendar): Promise<IResult<void>> {
    const s = calendar.toSnapshot();
    const stored = this.source.database
      .prepare('SELECT version FROM listing_calendars WHERE listing_id = ?')
      .get(s.listingId) as { version: number } | undefined;
    if ((stored?.version ?? 0) !== s.version) {
      return Result.fail(
        new ConcurrencyConflictException('Booking', 'The calendar changed since it was read', {
          listingId: s.listingId,
        }),
      );
    }
    SqliteUnitOfWork.write(this.source, database => {
      const changes = stored
        ? database
            .prepare('UPDATE listing_calendars SET version = ? WHERE id = ? AND version = ?')
            .run(s.version + 1, s.id, s.version).changes
        : database
            .prepare('INSERT OR IGNORE INTO listing_calendars (id, listing_id, version) VALUES (?, ?, ?)')
            .run(s.id, s.listingId, s.version + 1).changes;
      if (changes !== 1) throw new Error(`The calendar of listing ${s.listingId} changed since it was read`);
      database.prepare('DELETE FROM calendar_nights WHERE listing_id = ?').run(s.listingId);
      const insert = database.prepare(
        'INSERT INTO calendar_nights (listing_id, night, reason, booking_id, held_until) VALUES (?, ?, ?, ?, ?)',
      );
      for (const night of s.blocked) insert.run(s.listingId, night, 'blocked', null, null);
      for (const { night, bookingId, heldUntil } of s.booked) {
        insert.run(s.listingId, night, 'booked', bookingId, heldUntil);
      }
    });
    return Result.ok();
  }
}
