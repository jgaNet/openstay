import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ListingCalendar } from '@Contexts/Booking/Domain/ListingCalendar/ListingCalendar';
import { IListingCalendarRepository } from '@Contexts/Booking/Domain/ListingCalendar/Ports/IListingCalendarRepository';

import { isUniqueViolation, type PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type CalendarRow = { id: string; version: number };

/**
 * Calendars in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?),
 * and a second calendar for the same listing, or a night taken twice, is refused by a unique key, as a conflict.
 */
export class PostgresListingCalendarRepository implements IListingCalendarRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findByListing(listingId: string): Promise<ListingCalendar | undefined> {
    const row = (await this.db.writer.get(
      'SELECT id, version FROM listing_calendars WHERE listing_id = ?',
      listingId,
    )) as CalendarRow | undefined;
    if (!row) return undefined;

    const blocked = (await this.db.writer.all(
      'SELECT night FROM blocked_nights WHERE listing_id = ? ORDER BY night',
      listingId,
    )) as Array<{ night: string }>;
    const taken = (await this.db.writer.all(
      'SELECT night, booking_id, held_until, holder_id FROM taken_nights WHERE listing_id = ? ORDER BY night',
      listingId,
    )) as Array<{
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
        await this.db.writer.run(
          'INSERT INTO listing_calendars (id, listing_id, version) VALUES (?, ?, ?)',
          id,
          listingId,
          1,
        );
      } else {
        const { changes } = await this.db.writer.run(
          'UPDATE listing_calendars SET version = ? WHERE id = ? AND version = ?',
          version + 1,
          id,
          version,
        );
        if (Number(changes) === 0) return conflict(listingId);
      }

      await this.db.writer.run('DELETE FROM blocked_nights WHERE listing_id = ?', listingId);
      for (const night of snapshot.blockedNights) {
        await this.db.writer.run('INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?)', listingId, night);
      }

      await this.db.writer.run('DELETE FROM taken_nights WHERE listing_id = ?', listingId);
      for (const taken of snapshot.takenNights) {
        await this.db.writer.run(
          'INSERT INTO taken_nights (listing_id, night, booking_id, held_until, holder_id) VALUES (?, ?, ?, ?, ?)',
          listingId,
          taken.night,
          taken.bookingId,
          taken.heldUntil ?? null,
          taken.holderId ?? null,
        );
      }
      return Result.ok();
    } catch (error) {
      if (isUniqueViolation(error)) return conflict(listingId);
      return Result.fail(error);
    }
  }
}

function conflict(listingId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Booking', 'The calendar changed since it was read', { listingId }),
  );
}
