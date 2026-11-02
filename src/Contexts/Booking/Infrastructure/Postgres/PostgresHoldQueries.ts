import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { HoldView } from '@Contexts/Booking/Application/ReadModel/HoldView';
import { HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type HoldRow = {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
};

/** What Booking reads of holds, from the reader connection: committed rows only. */
export class PostgresHoldQueries implements IHoldQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async mine(travellerId: string, at: Date = new Date()): Promise<HoldView[]> {
    const rows = (await this.db.reader.all(
      `SELECT id, listing_id, check_in, check_out, guests, expires_at FROM holds
         WHERE traveller_id = ? AND status = ? AND expires_at > ?
         ORDER BY expires_at ASC, id ASC`,
      travellerId,
      HoldStatus.HELD,
      at.toISOString(),
    )) as HoldRow[];
    return rows.map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: Number(row.guests),
      expiresAt: row.expires_at,
    }));
  }
}
