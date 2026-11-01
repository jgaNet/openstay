import { IListingCalendarQueries } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

/**
 * What Booking reads of the nights that cannot be booked, from the reader connection: committed rows only. A night is
 * unavailable when its host blocked it or a booking took it.
 */
export class SqliteListingCalendarQueries implements IListingCalendarQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async blockedNights(listingId: string, from: string, to: string): Promise<string[]> {
    const rows = this.db.reader
      .prepare(
        `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
         UNION
         SELECT night FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
         ORDER BY night`,
      )
      .all(listingId, from, to, listingId, from, to) as Array<{ night: string }>;
    return rows.map(row => row.night);
  }

  async listingsWithBlockedNights(listingIds: string[], from: string, to: string): Promise<string[]> {
    if (listingIds.length === 0) return [];
    const marks = listingIds.map(() => '?').join(', ');
    const rows = this.db.reader
      .prepare(
        `SELECT DISTINCT listing_id FROM (
           SELECT listing_id, night FROM blocked_nights
           UNION ALL
           SELECT listing_id, night FROM taken_nights
         )
         WHERE night >= ? AND night < ? AND listing_id IN (${marks})`,
      )
      .all(from, to, ...listingIds) as Array<{ listing_id: string }>;
    return rows.map(row => row.listing_id);
  }
}
