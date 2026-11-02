import { IResult, Result } from '@Architecture/Domain';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { IQuoteRepository } from '@Contexts/Booking/Domain/Quote/Ports/IQuoteRepository';

/** Quotes in the application's database. A quote is added once and never updated. */
export class PostgresQuoteRepository implements IQuoteRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async save(quote: Quote): Promise<IResult<unknown>> {
    const s = quote.toSnapshot();
    try {
      await this.db.writer.run(
        `INSERT INTO quotes (id, listing_id, traveller_id, check_in, check_out, guests, nights, lines, total,
             cancellation_policy, house_pets, house_smoking, house_events, house_check_in_from, house_check_out_before,
             created_at, valid_until, promotion_code, nightly_prices)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        s.code,
        JSON.stringify(s.nightlyPrices),
      );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
