import { IResult, Result } from '@Architecture/Domain';

import { normalizedCode, PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';
import { PromotionCodeNotUsable } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCodeExceptions';
import { IPromotionCodeRepository } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeRepository';
import { IPromotionCodeUses } from '@Contexts/Pricing/Domain/PromotionCode/Ports/IPromotionCodeUses';

/**
 * Takes one use of a code for a booking. It runs inside the booking's transaction: the code is read as it is committed or written
 * by that transaction, its use is taken and saved behind its version, and a booking that fails rolls the use back with it. Two
 * bookings for the last use are serialised by the database's writer turn, so the second one is refused (docs/adr/0045-promotion-codes.md).
 */
export class PostgresPromotionCodeUses implements IPromotionCodeUses {
  constructor(private readonly codes: IPromotionCodeRepository) {}

  async takeUse(listingId: string, code: string): Promise<IResult<PromotionCode>> {
    const promotion = await this.codes.findByCode(listingId, normalizedCode(code));
    if (!promotion) return Result.fail(new PromotionCodeNotUsable({ listingId, code }));

    const used = promotion.use();
    if (used.isFailure()) return used;

    const saved = await this.codes.save(promotion);
    if (saved.isFailure()) return saved;

    return Result.ok(promotion);
  }
}
