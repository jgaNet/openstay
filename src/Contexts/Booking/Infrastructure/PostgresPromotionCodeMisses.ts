import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IPromotionCodeMisses } from '@Contexts/Booking/Domain/Quote/Ports/IPromotionCodeMisses';
import { PromotionCodeGuesser } from '@Contexts/Booking/Domain/Quote/PromotionCodeGuesses';

/** One row per listing, guesser (an account, or '' for every caller not signed in) and day (YYYY-MM-DD, UTC): the wrong codes given. */
const DDL = `
  CREATE TABLE IF NOT EXISTS promotion_code_misses (
    listing_id TEXT NOT NULL,
    guesser TEXT NOT NULL,
    day TEXT NOT NULL,
    misses INTEGER NOT NULL,
    PRIMARY KEY (listing_id, guesser, day)
  );
  CREATE INDEX IF NOT EXISTS promotion_code_misses_day ON promotion_code_misses (day);
`;

/**
 * The wrong promotion codes of the day in the database (ADR 156, ADR 159): every instance counts in the same rows and a restart
 * forgets nothing. A miss is written on the database's connection of its own (`autonomous()`), committed at once, so that it outlives
 * the refused quote's transaction; it is added in one statement, so two instances counting at once lose none. The days before the one
 * counted are forgotten as a miss is added.
 */
export class PostgresPromotionCodeMisses implements IPromotionCodeMisses {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('booking', DDL);
  }

  async count({ listingId, by, day }: PromotionCodeGuesser): Promise<number> {
    const [row] = await this.database.autonomous<{ misses: number }>(
      'SELECT misses FROM promotion_code_misses WHERE listing_id = ? AND guesser = ? AND day = ?',
      listingId,
      by ?? '',
      day,
    );
    return row?.misses ?? 0;
  }

  async add({ listingId, by, day }: PromotionCodeGuesser): Promise<void> {
    await this.database.autonomous(
      `INSERT INTO promotion_code_misses AS kept (listing_id, guesser, day, misses) VALUES (?, ?, ?, 1)
       ON CONFLICT (listing_id, guesser, day) DO UPDATE SET misses = kept.misses + 1`,
      listingId,
      by ?? '',
      day,
    );
    await this.database.autonomous('DELETE FROM promotion_code_misses WHERE day < ?', day);
  }
}
