import { IResult, Result } from '@Architecture/Domain';

import {
  ILastMinuteDiscountCopies,
  LastMinuteDiscountCopy,
} from '@Contexts/Listings/Domain/Listing/Ports/ILastMinuteDiscountCopies';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** Listings' copy of each listing's last-minute discount, in the application's database; one row per listing, replaced whole. */
export class PostgresLastMinuteDiscountCopies implements ILastMinuteDiscountCopies {
  constructor(private readonly db: PostgresDatabase) {}

  async record(listingId: string, discount: LastMinuteDiscountCopy): Promise<IResult<unknown>> {
    try {
      await this.db.writer.run(
        `INSERT INTO listing_last_minute_discounts (listing_id, within_days, percent) VALUES (?, ?, ?)
         ON CONFLICT (listing_id) DO UPDATE SET within_days = EXCLUDED.within_days, percent = EXCLUDED.percent`,
        listingId,
        discount.withinDays,
        discount.percent,
      );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
