import { IResult } from '@Architecture/Domain';

import { PromotionCode } from '@Contexts/Pricing/Domain/PromotionCode/PromotionCode';

/** Loads and saves promotion codes: one aggregate per code. */
export interface IPromotionCodeRepository {
  /** The code of this listing with this spelling (in capitals), or undefined. */
  findByCode(listingId: string, code: string): Promise<PromotionCode | undefined>;
  /** Stores the code at its version + 1 (a new one at version 1). A stale version is a ConcurrencyConflict, a failed result. */
  save(code: PromotionCode): Promise<IResult<unknown>>;
}
