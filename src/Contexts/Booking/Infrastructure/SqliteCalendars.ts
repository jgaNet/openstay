import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';
import { calendarTables, NIGHT_STILL_TAKEN } from '@Contexts/Booking/Infrastructure/SqliteCalendarStore';

/**
 * The calendars, in the application's SQLite file (ADR 2): a row is a night a listing cannot give —
 * blocked by its host, held by a request or taken by a booking; a night without one, or held by a request past its time, is
 * free. The
 * repository of the calendars writes it.
 */
export class SqliteCalendars implements ICalendars {
  constructor(
    private readonly source: SqliteDataSource,
    private readonly now: () => Date = () => new Date(),
  ) {
    calendarTables(source);
  }

  async canGiveEvery(listingIds: string[], nights: string[]): Promise<string[]> {
    if (listingIds.length === 0 || nights.length === 0) return listingIds;
    const rows = this.source.database
      .prepare(
        `SELECT DISTINCT listing_id FROM calendar_nights
         WHERE listing_id IN (SELECT value FROM json_each(?)) AND night IN (SELECT value FROM json_each(?))
           AND ${NIGHT_STILL_TAKEN}`,
      )
      .all(JSON.stringify(listingIds), JSON.stringify(nights), this.now().toISOString()) as { listing_id: string }[];
    const taken = new Set(rows.map(row => row.listing_id));
    return listingIds.filter(id => !taken.has(id));
  }

  async takenAmong(listingId: string, nights: string[]): Promise<string[]> {
    if (nights.length === 0) return [];
    const rows = this.source.database
      .prepare(
        `SELECT night FROM calendar_nights
         WHERE listing_id = ? AND night IN (SELECT value FROM json_each(?))
           AND ${NIGHT_STILL_TAKEN} ORDER BY night`,
      )
      .all(listingId, JSON.stringify(nights), this.now().toISOString()) as { night: string }[];
    return rows.map(({ night }) => night);
  }
}
