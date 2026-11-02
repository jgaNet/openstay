import { IListingCalendarQueries, NightsOccupied } from '@Contexts/Booking/Application/Ports/IListingCalendarQueries';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/**
 * What Booking reads of the nights that cannot be booked, from the reader connection: committed rows only. A night is
 * unavailable when its host blocked it or a booking holds it at the moment asked about: a request's hold ends at its
 * expiry, so its nights are free from then on even before anyone releases them.
 */
export class PostgresListingCalendarQueries implements IListingCalendarQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async blockedNights(
    listingId: string,
    from: string,
    to: string,
    at: Date = new Date(),
    by?: string,
  ): Promise<string[]> {
    const now = at.toISOString();
    // A traveller's own holds are not unavailable to them: they are the nights the traveller quotes and books.
    const own = by === undefined ? '' : ' AND (holder_id IS NULL OR holder_id != ?)';
    const params = by === undefined ? [] : [by];
    const rows = (await this.db.reader.all(
      `SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?
         UNION
         SELECT night FROM taken_nights WHERE listing_id = ? AND night >= ? AND night < ?
           AND (held_until IS NULL OR held_until > ?)${own}
         ORDER BY night`,
      listingId,
      from,
      to,
      listingId,
      from,
      to,
      now,
      ...params,
    )) as Array<{ night: string }>;
    return rows.map(row => row.night);
  }

  async listingsWithBlockedNights(
    listingIds: string[],
    from: string,
    to: string,
    at: Date = new Date(),
  ): Promise<string[]> {
    if (listingIds.length === 0) return [];
    const marks = listingIds.map(() => '?').join(', ');
    const rows = (await this.db.reader.all(
      `SELECT DISTINCT listing_id FROM (
           SELECT listing_id, night FROM blocked_nights
           UNION ALL
           SELECT listing_id, night FROM taken_nights WHERE held_until IS NULL OR held_until > ?
         )
         WHERE night >= ? AND night < ? AND listing_id IN (${marks})`,
      at.toISOString(),
      from,
      to,
      ...listingIds,
    )) as Array<{ listing_id: string }>;
    return rows.map(row => row.listing_id);
  }

  async occupancyOf(listingIds: string[], from: string, to: string): Promise<NightsOccupied[]> {
    const length = nightsBetween(from, to);
    const occupancy: NightsOccupied[] = [];
    for (const listingId of listingIds) {
      const blocked = await this.db.reader.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?`,
        listingId,
        from,
        to,
      );
      const taken = await this.db.reader.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM taken_nights
         WHERE listing_id = ? AND night >= ? AND night < ? AND held_until IS NULL
           AND night NOT IN (SELECT night FROM blocked_nights WHERE listing_id = ?)`,
        listingId,
        from,
        to,
        listingId,
      );
      occupancy.push({
        listingId,
        availableNights: length - Number(blocked?.n ?? 0),
        bookedNights: Number(taken?.n ?? 0),
      });
    }
    return occupancy;
  }
}

/** The number of nights from `from` up to the night before `to`, both real days written as YYYY-MM-DD. */
function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
