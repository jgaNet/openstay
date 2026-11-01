import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { ICalendars } from '@Contexts/Booking/Domain/Search/Ports/ICalendars';

/**
 * The calendars, in the application's SQLite file (ADR 2): a row is a night a listing cannot give —
 * blocked by its host, held by a request or taken by a booking; a night without one is free. The
 * features that block, hold and take nights write it; until then every night is free.
 */
export class SqliteCalendars implements ICalendars {
  constructor(private readonly source: SqliteDataSource) {
    source.database.exec(`CREATE TABLE IF NOT EXISTS calendar_nights (
      listing_id TEXT NOT NULL,
      night TEXT NOT NULL,
      PRIMARY KEY (listing_id, night)
    )`);
  }

  async canGiveEvery(listingIds: string[], nights: string[]): Promise<string[]> {
    if (listingIds.length === 0 || nights.length === 0) return listingIds;
    const rows = this.source.database
      .prepare(
        `SELECT DISTINCT listing_id FROM calendar_nights
         WHERE listing_id IN (SELECT value FROM json_each(?)) AND night IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(listingIds), JSON.stringify(nights)) as { listing_id: string }[];
    const taken = new Set(rows.map(row => row.listing_id));
    return listingIds.filter(id => !taken.has(id));
  }
}
