import { IPromotionCodeQueries } from '@Contexts/Pricing/Application/Ports/IPromotionCodeQueries';
import { PromotionCodeView } from '@Contexts/Pricing/Application/ReadModel/PromotionCodeView';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type PromotionRow = {
  id: string;
  code: string;
  percent: number;
  uses: number;
  uses_taken: number;
};

/** A listing's promotion codes as a host reads them, from committed rows, in the order they were created. */
export class PostgresPromotionCodeQueries implements IPromotionCodeQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async forListing(listingId: string): Promise<PromotionCodeView[]> {
    const rows = (await this.db.reader.all(
      'SELECT id, code, percent, uses, uses_taken FROM promotion_codes WHERE listing_id = ? ORDER BY seq',
      listingId,
    )) as PromotionRow[];
    return rows.map(row => ({
      id: row.id,
      code: row.code,
      percent: Number(row.percent),
      uses: Number(row.uses),
      usesLeft: Number(row.uses) - Number(row.uses_taken),
    }));
  }
}
