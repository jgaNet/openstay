import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HoldView } from '@Contexts/Booking/Domain/Hold/HoldReadModels';
import { IHoldQueries } from '@Contexts/Booking/Domain/Hold/Ports/IHoldQueries';

/** The holds as their traveller reads them, from the table PostgresHolds keeps. */
export class PostgresHoldQueries implements IHoldQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findRunningByTraveller(travellerId: string, at: Date): Promise<HoldView[]> {
    const rows = await this.database.all<{
      id: string;
      listing_id: string;
      check_in: string;
      check_out: string;
      guests: number;
      expires_at: string;
      group_id: string | null;
    }>(
      `SELECT id, listing_id, check_in, check_out, guests, expires_at, group_id FROM holds
        WHERE traveller_id = ? AND status = 'held' AND expires_at > ?
        ORDER BY expires_at COLLATE "C", id COLLATE "C"`,
      travellerId,
      at.toISOString(),
    );
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: row.expires_at,
      groupId: row.group_id,
    }));
  }
}
