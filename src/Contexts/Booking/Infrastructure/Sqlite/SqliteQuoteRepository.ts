import { IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';

/** Quotes in the application's database. A quote is added once and never updated. */
export class SqliteQuoteRepository implements IQuoteRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async save(quote: Quote): Promise<IResult<unknown>> {
    const s = quote.toSnapshot();
    try {
      this.db.writer
        .prepare(
          `INSERT INTO quotes (id, listing_id, traveller_id, check_in, check_out, guests, nights, lines, total,
             cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before,
             created_at, valid_until)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          s.id,
          s.listingId,
          s.travellerId,
          s.checkIn,
          s.checkOut,
          s.guests,
          s.nights,
          JSON.stringify(s.lines),
          s.total,
          s.cancellationPolicy,
          s.houseRules.pets ? 1 : 0,
          s.houseRules.smoking ? 1 : 0,
          s.houseRules.events ? 1 : 0,
          s.houseRules.checkInFrom,
          s.houseRules.checkOutBefore,
          s.createdAt,
          s.validUntil,
        );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
