import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { IPromotionCodeRepository } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeRepository';

type PromotionRow = {
  id: string;
  listing_id: string;
  code: string;
  percent: number;
  uses: number;
  uses_taken: number;
  version: number;
};

/** Promotion codes in the application's database. The version check is the write itself (UPDATE ... WHERE version = ?). */
export class PostgresPromotionCodeRepository implements IPromotionCodeRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findByCode(listingId: string, code: string): Promise<PromotionCode | undefined> {
    const row = (await this.db.writer.get(
      'SELECT id, listing_id, code, percent, uses, uses_taken, version FROM promotion_codes WHERE listing_id = ? AND code = ?',
      listingId,
      code,
    )) as PromotionRow | undefined;
    return row ? toPromotion(row) : undefined;
  }

  async save(promotion: PromotionCode): Promise<IResult<unknown>> {
    const s = promotion.toSnapshot();
    try {
      if (s.version === 0) {
        await this.db.writer.run(
          'INSERT INTO promotion_codes (id, listing_id, code, percent, uses, uses_taken, version) VALUES (?, ?, ?, ?, ?, ?, ?)',
          s.id,
          s.listingId,
          s.code,
          s.percent,
          s.uses,
          s.usesTaken,
          1,
        );
        return Result.ok();
      }

      const { changes } = await this.db.writer.run(
        'UPDATE promotion_codes SET version = ?, uses_taken = ? WHERE id = ? AND version = ?',
        s.version + 1,
        s.usesTaken,
        s.id,
        s.version,
      );
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Pricing', 'The promotion code changed since it was read', {
            listingId: s.listingId,
            code: s.code,
          }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toPromotion(row: PromotionRow): PromotionCode {
  return PromotionCode.fromSnapshot({
    id: row.id,
    listingId: row.listing_id,
    version: Number(row.version),
    code: row.code,
    percent: Number(row.percent),
    uses: Number(row.uses),
    usesTaken: Number(row.uses_taken),
  });
}
