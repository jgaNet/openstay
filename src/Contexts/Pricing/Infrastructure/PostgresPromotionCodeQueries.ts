import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PromotionCodeView } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeReadModels';
import { IPromotionCodeQueries } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeQueries';
import { usesLeftOf } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

import { PromotionCodeRow } from './PostgresPromotionCodes';

/** The promotion codes of a listing as read models, from the table they are written to. Stateless over the database (ADR 44). */
export class PostgresPromotionCodeQueries implements IPromotionCodeQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByListing(listingId: string): Promise<PromotionCodeView[]> {
    const rows = await this.database.all<PromotionCodeRow>(
      'SELECT * FROM promotion_codes WHERE listing_id = ? ORDER BY seq',
      listingId,
    );
    return rows.map(row => ({
      id: row.id,
      code: row.code,
      percent: row.percent,
      uses: row.uses,
      usesLeft: usesLeftOf({ uses: row.uses, used: row.used }),
    }));
  }
}
