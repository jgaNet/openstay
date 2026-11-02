import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { HoldView } from '@Contexts/Booking/Domain/Hold/HoldReadModels';
import { IHoldQueries } from '@Contexts/Booking/Domain/Hold/Ports/IHoldQueries';

/** The holds as their traveller reads them, from the table SqliteHolds keeps. */
export class SqliteHoldQueries implements IHoldQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findRunningByTraveller(travellerId: string, at: Date): Promise<HoldView[]> {
    const rows = this.database.connection
      .prepare(
        "SELECT id, listing_id, check_in, check_out, guests, expires_at FROM holds WHERE traveller_id = ? AND status = 'held' AND expires_at > ? ORDER BY expires_at, id",
      )
      .all(travellerId, at.toISOString()) as {
      id: string;
      listing_id: string;
      check_in: string;
      check_out: string;
      guests: number;
      expires_at: string;
    }[];
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: row.expires_at,
    }));
  }
}
