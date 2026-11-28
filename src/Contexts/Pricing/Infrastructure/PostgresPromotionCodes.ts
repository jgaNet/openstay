import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { IPromotionCodes } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodes';
import { PromotionCodeExists } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';

/**
 * The promotion codes in the `pricing` schema (ADR 47). A name is unique on its listing; `seq` is the order the codes were created
 * in, for the list that reads them. A code's percentage and uses never change; only the uses taken do, behind the version.
 */
export const PROMOTION_CODES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS promotion_codes (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    code TEXT NOT NULL,
    percent INTEGER NOT NULL,
    uses INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL,
    seq BIGSERIAL,
    UNIQUE (listing_id, code)
  );
`;

export type PromotionCodeRow = {
  id: string;
  listing_id: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
  version: number;
  seq: number;
};

/** The promotion codes, read and saved as aggregates. The version is the optimistic-concurrency check: a code taken at version n is stored at n + 1 only if its row is still at n. */
export class PostgresPromotionCodes implements IPromotionCodes {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('pricing', PROMOTION_CODES_SCHEMA);
  }

  async findByListingAndCode(listingId: string, code: string): Promise<PromotionCode | null> {
    const row = await this.database.get<PromotionCodeRow>(
      'SELECT * FROM promotion_codes WHERE listing_id = ? AND code = ?',
      listingId,
      code,
    );
    return row ? PromotionCode.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(code: PromotionCode): Promise<IResult<undefined>> {
    const s = code.toSnapshot();

    if (code.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO promotion_codes (id, listing_id, code, percent, uses, used, version) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (listing_id, code) DO NOTHING',
        s.id,
        s.listingId,
        s.code,
        s.percent,
        s.uses,
        s.used,
        1,
      );
      if (inserted === 0) return Result.fail(new PromotionCodeExists(s.code));
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE promotion_codes SET used = ?, version = ? WHERE id = ? AND version = ?',
      s.used,
      code.version + 1,
      s.id,
      code.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Pricing', 'The promotion code changed since it was read', { id: s.id }),
      );
    }
    return Result.ok();
  }
}

export function toSnapshot(row: PromotionCodeRow) {
  return {
    id: row.id,
    listingId: row.listing_id,
    code: row.code,
    percent: row.percent,
    uses: row.uses,
    used: row.used,
    version: row.version,
  };
}
