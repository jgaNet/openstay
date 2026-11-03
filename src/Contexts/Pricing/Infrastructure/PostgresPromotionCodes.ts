import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IPromotionCodeQueries } from '@Contexts/Pricing/Application/Ports/IPromotionCodeQueries';
import { IPromotionCodes } from '@Contexts/Pricing/Application/Ports/IPromotionCodes';
import { PromotionCodeReadModel } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeReadModel';
import { IPromotionCodeTerms, PromotionCodeTermsFields } from '@Contexts/Pricing/Domain/Ports/IPromotionCodeTerms';
import { PromotionCode, PromotionCodeSnapshot } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { PromotionCodeTaken } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { PromotionCodeText } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeText';

type CodeRow = {
  id: string;
  listing_id: string;
  code: string;
  percent: number;
  uses: number;
  used: number;
  version: number;
};

const COLUMNS = 'id, listing_id, code, percent, uses, used, version';

/**
 * The promotion codes in the application's database: one row per code, its uses written at the version they were read at. A code is
 * unique on its listing, and the codes of a listing are listed in the order they were created.
 */
export class PostgresPromotionCodes implements IPromotionCodes, IPromotionCodeQueries, IPromotionCodeTerms {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS pricing',
      `CREATE TABLE IF NOT EXISTS pricing.promotion_codes (
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        id TEXT PRIMARY KEY,
        listing_id TEXT NOT NULL,
        code TEXT NOT NULL,
        percent INTEGER NOT NULL,
        uses INTEGER NOT NULL,
        used INTEGER NOT NULL,
        version INTEGER NOT NULL,
        UNIQUE (listing_id, code)
      )`,
      'CREATE INDEX IF NOT EXISTS promotion_codes_by_listing ON pricing.promotion_codes (listing_id)',
    );
  }

  async findByCode({ listingId, code }: { listingId: string; code: string }): Promise<PromotionCode | null> {
    const row = await this.row(listingId, code);
    return row ? PromotionCode.fromSnapshot(toSnapshot(row)) : null;
  }

  async termsOf({ listingId, code }: { listingId: string; code: string }): Promise<PromotionCodeTermsFields | null> {
    const row = await this.row(listingId, code);
    if (!row) return null;
    return { code: row.code, percent: row.percent, usesLeft: row.uses - row.used };
  }

  async save(code: PromotionCode): Promise<IResult<unknown>> {
    const s = code.toSnapshot();
    if (s.version === 0) {
      const inserted = await this.database.query(
        `INSERT INTO pricing.promotion_codes (id, listing_id, code, percent, uses, used, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
        [s.id, s.listingId, s.code, s.percent, s.uses, s.used, s.version + 1],
      );
      return inserted.rowCount === 0 ? Result.fail(new PromotionCodeTaken()) : Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE pricing.promotion_codes SET used = $1, version = $2 WHERE id = $3 AND version = $4',
      [s.used, s.version + 1, s.id, s.version],
    );
    return updated.rowCount === 0
      ? Result.fail(new ConcurrencyConflictException('Pricing', 'The promotion code changed since it was read'))
      : Result.ok();
  }

  async listOfListing(listingId: string): Promise<PromotionCodeReadModel[]> {
    const { rows } = await this.database.query<CodeRow>(
      `SELECT ${COLUMNS} FROM pricing.promotion_codes WHERE listing_id = $1 ORDER BY seq`,
      [listingId],
    );
    return rows.map(row => ({
      id: row.id,
      code: row.code,
      percent: row.percent,
      uses: row.uses,
      usesLeft: row.uses - row.used,
    }));
  }

  private async row(listingId: string, code: string): Promise<CodeRow | null> {
    const text = PromotionCodeText.create(code);
    if (text.isFailure()) return null;
    const { rows } = await this.database.query<CodeRow>(
      `SELECT ${COLUMNS} FROM pricing.promotion_codes WHERE listing_id = $1 AND code = $2`,
      [listingId, text.data.details],
    );
    return rows[0] ?? null;
  }
}

function toSnapshot(row: CodeRow): PromotionCodeSnapshot {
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
